-- Puff · video submissions (Supabase Storage).
-- Requires 20261028000000_profiles_crews.sql and 20261029000000_challenges.sql.
--
-- Model
--   • Video files live in the private Storage bucket `challenge-videos`, never in
--     the database. The table below stores only metadata + the object path.
--   • Object path: {crew_id}/{challenge_id}/{user_id}/{random_uuid}.{ext}
--     Storage policies read the path to decide access:
--       read   → you're a member of that crew
--       upload → it's your own folder, you're a participant, the challenge is live
--       delete → your own file that no submission points to (replaced/failed uploads)
--     Nobody can overwrite an object; replacing a clip uploads a new file.
--   • One submission per participant per challenge (unique), tied to the
--     participant row by foreign key, so a submission can't exist without a
--     matching (challenge, member) participation record.
--   • Submissions are written only through submit_video(), which checks the
--     deadline, the path, and that the uploaded file really exists.
--   • This phase doesn't change completion or Puffs: admins still confirm makes.

-- ─────────────────────────────────────────────────────────────────────────────
-- Bucket (private). 50 MB matches the Free plan's per-file upload limit; raise
-- both this and the project limit (Storage → Settings) on a paid plan.
-- ─────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'challenge-videos',
  'challenge-videos',
  false,
  52428800,
  array['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v']
)
on conflict (id) do update
set public             = false,
    file_size_limit    = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- ─────────────────────────────────────────────────────────────────────────────
-- Submissions table
-- ─────────────────────────────────────────────────────────────────────────────
create table public.challenge_submissions (
  id           uuid primary key default gen_random_uuid(),
  challenge_id uuid not null,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  video_path   text not null unique check (
    video_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(mp4|mov|webm|m4v)$'
  ),
  caption      text not null default '' check (char_length(caption) <= 280),
  content_type text not null check (content_type like 'video/%'),
  size_bytes   bigint not null check (size_bytes > 0),
  -- When the current clip was uploaded (updated when it's replaced).
  submitted_at timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint challenge_submissions_one_per_member unique (challenge_id, user_id),
  constraint challenge_submissions_participant_fkey
    foreign key (challenge_id, user_id)
    references public.challenge_participants (challenge_id, user_id)
    on delete cascade
);

create trigger challenge_submissions_set_updated_at
  before update on public.challenge_submissions
  for each row execute function private.set_updated_at();

revoke all on public.challenge_submissions from anon, authenticated;
grant select on public.challenge_submissions to authenticated;

alter table public.challenge_submissions enable row level security;

create policy "Members read submissions in their crews"
  on public.challenge_submissions for select to authenticated
  using (private.is_crew_member(private.challenge_crew(challenge_id)));

-- ─────────────────────────────────────────────────────────────────────────────
-- Storage policy helpers. They parse the object path; anything malformed is denied.
-- ─────────────────────────────────────────────────────────────────────────────
create function private.is_uuid(value text)
returns boolean
language sql immutable set search_path = ''
as $$
  select value ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;

create function private.can_read_video(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when private.is_uuid(split_part(object_name, '/', 1))
      then private.is_crew_member(split_part(object_name, '/', 1)::uuid)
    else false
  end;
$$;

create function private.can_upload_video(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when private.is_uuid(split_part(object_name, '/', 1))
     and private.is_uuid(split_part(object_name, '/', 2))
     and private.is_uuid(split_part(object_name, '/', 3))
     and split_part(object_name, '/', 3) = (select auth.uid())::text
     and object_name ~ '^[^/]+/[^/]+/[^/]+/[0-9a-f-]{36}\.(mp4|mov|webm|m4v)$'
    then exists (
      select 1
      from public.challenges c
      join public.challenge_participants p
        on p.challenge_id = c.id and p.user_id = (select auth.uid())
      where c.id = split_part(object_name, '/', 2)::uuid
        and c.crew_id = split_part(object_name, '/', 1)::uuid
        and c.status = 'published'
        and now() >= c.starts_at
        and now() < c.deadline
    )
    else false
  end;
$$;

create function private.can_delete_video(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select split_part(object_name, '/', 3) = (select auth.uid())::text
    and not exists (select 1 from public.challenge_submissions s where s.video_path = object_name);
$$;

revoke all on function
  private.is_uuid(text),
  private.can_read_video(text),
  private.can_upload_video(text),
  private.can_delete_video(text)
from public;

grant execute on function
  private.is_uuid(text),
  private.can_read_video(text),
  private.can_upload_video(text),
  private.can_delete_video(text)
to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Storage policies (storage.objects already has RLS enabled by Supabase).
-- No UPDATE policy: existing objects can't be overwritten.
-- ─────────────────────────────────────────────────────────────────────────────
create policy "Crew members watch their crew's clips"
  on storage.objects for select to authenticated
  using (bucket_id = 'challenge-videos' and private.can_read_video(name));

create policy "Participants upload their own clip while the challenge is live"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'challenge-videos' and private.can_upload_video(name));

create policy "Members delete their own unused uploads"
  on storage.objects for delete to authenticated
  using (bucket_id = 'challenge-videos' and private.can_delete_video(name));

-- ─────────────────────────────────────────────────────────────────────────────
-- submit_video: records (or replaces) the caller's clip after the file upload.
-- Returns the previous object path when a clip was replaced, so the app can
-- delete the old file; null otherwise.
-- ─────────────────────────────────────────────────────────────────────────────
create function public.submit_video(target_challenge uuid, new_video_path text, new_caption text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  uid        uuid := auth.uid();
  c          public.challenges;
  object_row storage.objects;
  previous   text;
begin
  if uid is null then
    raise exception 'You need to be signed in.';
  end if;

  select * into c from public.challenges where id = target_challenge;
  if not found or not private.is_crew_member(c.crew_id) then
    raise exception 'That challenge doesn''t exist.';
  end if;

  if not exists (
    select 1 from public.challenge_participants
    where challenge_id = target_challenge and user_id = uid
  ) then
    raise exception 'You joined after this challenge started, so you can''t submit to it.';
  end if;

  if c.status <> 'published' then
    raise exception 'This challenge isn''t live.';
  end if;
  if now() < c.starts_at then
    raise exception 'This challenge hasn''t started yet.';
  end if;
  if now() >= c.deadline then
    raise exception 'The deadline has passed. Submissions are closed.';
  end if;

  if coalesce(split_part(new_video_path, '/', 1), '') <> c.crew_id::text
     or split_part(new_video_path, '/', 2) <> target_challenge::text
     or split_part(new_video_path, '/', 3) <> uid::text then
    raise exception 'That upload doesn''t belong to this challenge.';
  end if;

  select * into object_row
  from storage.objects o
  where o.bucket_id = 'challenge-videos' and o.name = new_video_path;
  if not found then
    raise exception 'The upload didn''t finish. Try again.';
  end if;

  -- Lock this member's submission row (if any) so concurrent replaces serialize.
  select s.video_path into previous
  from public.challenge_submissions s
  where s.challenge_id = target_challenge and s.user_id = uid
  for update;

  insert into public.challenge_submissions
    (challenge_id, user_id, video_path, caption, content_type, size_bytes)
  values (
    target_challenge,
    uid,
    new_video_path,
    btrim(coalesce(new_caption, '')),
    coalesce(object_row.metadata ->> 'mimetype', 'video/mp4'),
    coalesce((object_row.metadata ->> 'size')::bigint, 1)
  )
  on conflict (challenge_id, user_id) do update
  set video_path   = excluded.video_path,
      caption      = excluded.caption,
      content_type = excluded.content_type,
      size_bytes   = excluded.size_bytes,
      submitted_at = now();

  return case when previous is distinct from new_video_path then previous end;
end;
$$;

revoke execute on function public.submit_video(uuid, text, text) from public, anon, authenticated;
grant execute on function public.submit_video(uuid, text, text) to authenticated;
