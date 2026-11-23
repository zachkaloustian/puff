-- Puff · trick video on each challenge.
-- Requires the three earlier migrations.
--
--   • The admin who sets a challenge uploads a clip of themselves landing the
--     trick. It's stored in the same private bucket under
--       {crew_id}/{challenge_id}/demo/{random_uuid}.{ext}
--     and the challenge row keeps only the path + metadata.
--   • A challenge needs this video before it can be published. Drafts can be
--     saved without one.
--   • Whoever uploaded the trick video has landed it, so they're COMPLETED for
--     that challenge (set on publish, or when the video is added to a live one).
--   • Only crew admins can upload, replace, or clean up trick videos, and only
--     until the deadline. Crew members can watch them (existing read policy).

-- ─────────────────────────────────────────────────────────────────────────────
-- Columns
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.challenges
  add column demo_video_path   text unique check (
    demo_video_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/demo/[0-9a-f-]{36}\.(mp4|mov|webm|m4v)$'
  ),
  add column demo_content_type text check (demo_content_type like 'video/%'),
  add column demo_size_bytes   bigint check (demo_size_bytes > 0),
  add column demo_uploaded_by  uuid references public.profiles (id) on delete set null,
  add column demo_uploaded_at  timestamptz;

-- ─────────────────────────────────────────────────────────────────────────────
-- Storage policies for the demo/ folder (added alongside the member-clip ones)
-- ─────────────────────────────────────────────────────────────────────────────
create function private.can_upload_demo(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when private.is_uuid(split_part(object_name, '/', 1))
     and private.is_uuid(split_part(object_name, '/', 2))
     and object_name ~ '^[^/]+/[^/]+/demo/[0-9a-f-]{36}\.(mp4|mov|webm|m4v)$'
    then exists (
      select 1 from public.challenges c
      where c.id = split_part(object_name, '/', 2)::uuid
        and c.crew_id = split_part(object_name, '/', 1)::uuid
        and private.is_crew_admin(c.crew_id)
        and (c.status = 'draft' or (c.status = 'published' and now() < c.deadline))
    )
    else false
  end;
$$;

create function private.can_delete_demo(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when private.is_uuid(split_part(object_name, '/', 1))
     and split_part(object_name, '/', 3) = 'demo'
    then private.is_crew_admin(split_part(object_name, '/', 1)::uuid)
     and not exists (select 1 from public.challenges c where c.demo_video_path = object_name)
    else false
  end;
$$;

revoke all on function private.can_upload_demo(text), private.can_delete_demo(text) from public;
grant execute on function private.can_upload_demo(text), private.can_delete_demo(text) to authenticated;

create policy "Admins upload the trick video while the challenge is editable"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'challenge-videos' and private.can_upload_demo(name));

create policy "Admins delete unused trick videos"
  on storage.objects for delete to authenticated
  using (bucket_id = 'challenge-videos' and private.can_delete_demo(name));

-- ─────────────────────────────────────────────────────────────────────────────
-- set_challenge_demo: attach (or replace) the trick video after uploading it.
-- Returns the replaced path so the app can delete the old file; null otherwise.
-- ─────────────────────────────────────────────────────────────────────────────
create function public.set_challenge_demo(target_challenge uuid, new_video_path text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  uid        uuid := auth.uid();
  c          public.challenges;
  object_row storage.objects;
begin
  select * into c from public.challenges where id = target_challenge for update;
  if not found or not private.is_crew_admin(c.crew_id) then
    raise exception 'Only crew admins can do that.';
  end if;

  if c.status = 'canceled' then
    raise exception 'Canceled challenges can''t be edited.';
  end if;
  if c.status = 'published' and now() >= c.deadline then
    raise exception 'This challenge is over, so it can''t be edited.';
  end if;

  if new_video_path is null
     or new_video_path not like c.crew_id::text || '/' || c.id::text || '/demo/%' then
    raise exception 'That upload doesn''t belong to this challenge.';
  end if;

  select * into object_row
  from storage.objects o
  where o.bucket_id = 'challenge-videos' and o.name = new_video_path;
  if not found then
    raise exception 'The upload didn''t finish. Try again.';
  end if;

  update public.challenges
  set demo_video_path   = new_video_path,
      demo_content_type = coalesce(object_row.metadata ->> 'mimetype', 'video/mp4'),
      demo_size_bytes   = coalesce((object_row.metadata ->> 'size')::bigint, 1),
      demo_uploaded_by  = uid,
      demo_uploaded_at  = now()
  where id = target_challenge;

  -- Adding the video to a live challenge: the uploader has landed it.
  if c.status = 'published' then
    update public.challenge_participants
    set status = 'completed', completed_at = now(), marked_by = uid
    where challenge_id = target_challenge and user_id = uid and status = 'pending';
  end if;

  return case when c.demo_video_path is distinct from new_video_path then c.demo_video_path end;
end;
$$;

revoke execute on function public.set_challenge_demo(uuid, text) from public, anon, authenticated;
grant execute on function public.set_challenge_demo(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- publish_challenge: now requires the trick video and completes its uploader.
-- (Same signature, so existing permissions are kept.)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.publish_challenge(target_challenge uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.challenges;
begin
  select * into c from public.challenges where id = target_challenge for update;
  if not found or not private.is_crew_admin(c.crew_id) then
    raise exception 'Only crew admins can do that.';
  end if;

  if c.status <> 'draft' then
    raise exception 'Only drafts can be published.';
  end if;
  if c.demo_video_path is null then
    raise exception 'Add a video of you landing the trick before publishing.';
  end if;
  if c.deadline <= now() then
    raise exception 'The deadline has already passed. Pick a later deadline.';
  end if;

  -- The one-open-challenge trigger runs here.
  update public.challenges
  set status = 'published', published_at = now()
  where id = target_challenge;

  -- Lock in participants: everyone in the crew right now.
  insert into public.challenge_participants (challenge_id, user_id)
  select target_challenge, m.user_id
  from public.crew_members m
  where m.crew_id = c.crew_id;

  -- Whoever filmed the trick video has landed it.
  update public.challenge_participants
  set status = 'completed', completed_at = now(), marked_by = c.demo_uploaded_by
  where challenge_id = target_challenge and user_id = c.demo_uploaded_by;
end;
$$;
