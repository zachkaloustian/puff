-- Puff · profile pictures (Supabase Storage).
-- Run after 20261124000000_crew_stats_reactions.sql.
--
-- Model
--   • Pictures live in the private Storage bucket `avatars`, never in the
--     database. profiles.avatar_path stores only the object path.
--   • Object path: {user_id}/{random_uuid}.{jpg|png|webp}
--     Storage policies read the path to decide access:
--       read   → it's yours, or you share a crew with its owner (same rule as profiles)
--       upload → your own folder only
--       delete → your own files, except the one your profile currently uses
--     Nobody can overwrite an object; changing your picture uploads a new file.
--   • avatar_path is only changed through set_avatar(), which checks the path
--     and that the uploaded file really exists.
--   • The app shrinks pictures to a 512×512 JPEG before uploading; the bucket's
--     limits are a backstop.

-- ─────────────────────────────────────────────────────────────────────────────
-- Column
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.profiles
  add column avatar_path text
  constraint profiles_avatar_path_format check (
    avatar_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
    and split_part(avatar_path, '/', 1) = id::text
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- Bucket (private, small images only)
-- ─────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public             = false,
    file_size_limit    = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- ─────────────────────────────────────────────────────────────────────────────
-- Storage policy helpers. They parse the object path; anything malformed is denied.
-- ─────────────────────────────────────────────────────────────────────────────
create function private.can_read_avatar(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when private.is_uuid(split_part(object_name, '/', 1)) then
      split_part(object_name, '/', 1) = (select auth.uid())::text
      or private.shares_crew_with(split_part(object_name, '/', 1)::uuid)
    else false
  end;
$$;

create function private.can_upload_avatar(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select split_part(object_name, '/', 1) = (select auth.uid())::text
    and object_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$';
$$;

create function private.can_delete_avatar(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select split_part(object_name, '/', 1) = (select auth.uid())::text
    and not exists (select 1 from public.profiles p where p.avatar_path = object_name);
$$;

revoke all on function
  private.can_read_avatar(text),
  private.can_upload_avatar(text),
  private.can_delete_avatar(text)
from public;

grant execute on function
  private.can_read_avatar(text),
  private.can_upload_avatar(text),
  private.can_delete_avatar(text)
to authenticated;

-- No UPDATE policy: existing objects can't be overwritten.
create policy "Crewmates see each other's profile pictures"
  on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.can_read_avatar(name));

create policy "Members upload their own profile picture"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and private.can_upload_avatar(name));

create policy "Members delete their own unused profile pictures"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and private.can_delete_avatar(name));

-- ─────────────────────────────────────────────────────────────────────────────
-- set_avatar: points the caller's profile at an uploaded picture (or clears it
-- with null). Returns the previous path so the app can delete that file.
-- ─────────────────────────────────────────────────────────────────────────────
create function public.set_avatar(new_path text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  me  uuid := (select auth.uid());
  old text;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;

  if new_path is not null then
    if split_part(new_path, '/', 1) <> me::text
       or new_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$' then
      raise exception 'That picture isn''t yours.' using errcode = '42501';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'avatars' and o.name = new_path) then
      raise exception 'The upload didn''t finish. Try again.' using errcode = 'P0002';
    end if;
  end if;

  select avatar_path into old from public.profiles where id = me for update;
  update public.profiles set avatar_path = new_path where id = me;
  return case when old is distinct from new_path then old end;
end;
$$;

revoke execute on function public.set_avatar(text) from public, anon, authenticated;
grant execute on function public.set_avatar(text) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Show pictures in lists: add avatar_path to the status view and the stats.
-- ─────────────────────────────────────────────────────────────────────────────
-- (Columns can only be added at the end, so the existing ones keep their order.)
create or replace view public.challenge_participant_statuses
with (security_invoker = true)
as
select
  p.challenge_id,
  c.crew_id,
  p.user_id,
  p.status,
  p.completed_at,
  p.marked_by,
  p.status::text as effective_status,
  c.status as challenge_status,
  c.starts_at,
  c.deadline,
  pr.username,
  pr.display_name,
  p.admin_override,
  c.finalized_at,
  pr.avatar_path
from public.challenge_participants p
join public.challenges c on c.id = p.challenge_id
left join public.profiles pr on pr.id = p.user_id;

-- A function's result columns can't be changed in place, so it is recreated.
-- Same rules as 20261124000000_crew_stats_reactions.sql; only avatar_path is new.
drop function public.crew_member_stats(uuid);

create function public.crew_member_stats(target_crew uuid)
returns table (
  user_id        uuid,
  username       text,
  display_name   text,
  role           public.crew_role,
  joined_at      timestamptz,
  completed      integer,
  puffs          integer,
  exempt         integer,
  completion_pct integer,
  current_streak integer,
  longest_streak integer,
  last_result_at timestamptz,
  avatar_path    text
)
language plpgsql stable security invoker set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_crew_member(target_crew) then
    raise exception 'You are not a member of this crew' using errcode = '42501';
  end if;

  return query
  with results as (
    select p.user_id, p.status, c.deadline,
      -- Number of Puffs at or after this result, newest first. Everything with
      -- the same count is one unbroken run; 0 = the current run.
      count(*) filter (where p.status = 'puffed') over (
        partition by p.user_id order by c.deadline desc, c.starts_at desc, c.id desc
        rows unbounded preceding
      ) as puffs_since
    from public.challenge_participants p
    join public.challenges c on c.id = p.challenge_id
    where c.crew_id = target_crew and c.status <> 'canceled' and p.status in ('completed', 'puffed')
  ),
  runs as (
    select r.user_id, r.puffs_since, count(*) filter (where r.status = 'completed') as length
    from results r
    group by r.user_id, r.puffs_since
  ),
  totals as (
    select p.user_id,
      count(*) filter (where p.status = 'completed' and c.status <> 'canceled') as completed,
      count(*) filter (where p.status = 'puffed'    and c.status <> 'canceled') as puffs,
      count(*) filter (where p.status = 'exempt'     or c.status =  'canceled') as exempt
    from public.challenge_participants p
    join public.challenges c on c.id = p.challenge_id
    where c.crew_id = target_crew
    group by p.user_id
  )
  select
    m.user_id,
    pr.username,
    pr.display_name,
    m.role,
    m.joined_at,
    coalesce(t.completed, 0)::integer,
    coalesce(t.puffs, 0)::integer,
    coalesce(t.exempt, 0)::integer,
    case when coalesce(t.completed, 0) + coalesce(t.puffs, 0) = 0 then null
         else round(100.0 * t.completed / (t.completed + t.puffs))::integer end,
    coalesce((select ru.length from runs ru where ru.user_id = m.user_id and ru.puffs_since = 0), 0)::integer,
    coalesce((select max(ru.length) from runs ru where ru.user_id = m.user_id), 0)::integer,
    (select max(r.deadline) from results r where r.user_id = m.user_id),
    pr.avatar_path
  from public.crew_members m
  join public.profiles pr on pr.id = m.user_id
  left join totals t on t.user_id = m.user_id
  where m.crew_id = target_crew;
end;
$$;

revoke execute on function public.crew_member_stats(uuid) from public, anon, authenticated;
grant execute on function public.crew_member_stats(uuid) to authenticated;
