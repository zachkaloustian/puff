-- Puff · anyone in the crew can set the week's challenge.
-- Run after 20261125000000_profile_pictures.sql. Safe to run again if a run failed partway.
--
-- Rules
--   • Any crew member can start a challenge: upload a video of them landing the
--     trick, name it, set the deadline, publish.
--   • Only one challenge can be open per crew (unchanged rule, enforced by the
--     challenges_one_open trigger with a crew lock). So the first person to
--     publish becomes the week's setter; anyone else trying gets told who beat
--     them. After that deadline, anyone (the same person or someone else) can
--     set the next one.
--   • The setter (created_by) runs their own challenge: drafts, trick video,
--     edits, publish, cancel. Drafts are visible only to the person writing them.
--   • Admins keep crew moderation: they can cancel any challenge, correct
--     statuses, and manage members. They no longer write other people's challenges.

-- ─────────────────────────────────────────────────────────────────────────────
-- Helpers
-- ─────────────────────────────────────────────────────────────────────────────
-- The caller set this challenge and is still in its crew.
create or replace function private.is_challenge_setter(c public.challenges)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select c.created_by = (select auth.uid()) and private.is_crew_member(c.crew_id);
$$;

revoke all on function private.is_challenge_setter(public.challenges) from public;
grant execute on function private.is_challenge_setter(public.challenges) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Who can see what: published challenges for the crew, drafts for their author.
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "Members read their crew's challenges" on public.challenges;

create policy "Members read their crew's challenges"
  on public.challenges for select to authenticated
  using (
    private.is_crew_member(crew_id)
    and (published_at is not null or created_by = (select auth.uid()))
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- One open challenge per crew — now says who already set it.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.enforce_one_open_challenge()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  setter text;
begin
  if new.status <> 'published' then
    return new;
  end if;

  -- Serialize publishes within a crew: when two people publish at the same
  -- moment, the second waits here and then sees the first one's challenge.
  perform 1 from public.crews where id = new.crew_id for update;

  select coalesce(pr.display_name, 'Someone') into setter
  from public.challenges other
  left join public.profiles pr on pr.id = other.created_by
  where other.crew_id = new.crew_id
    and other.id <> new.id
    and other.status = 'published'
    and (
      other.deadline > now()                                                -- still open or upcoming
      or (other.starts_at < new.deadline and new.starts_at < other.deadline) -- overlapping dates
    )
  limit 1;

  if found then
    raise exception '% already set this week''s challenge. You can set the next one after its deadline.', setter;
  end if;

  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Writing challenges
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.create_challenge(
  target_crew uuid,
  challenge_title text,
  challenge_description text,
  new_starts_at timestamptz,
  new_deadline timestamptz
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_id uuid;
begin
  if not private.is_crew_member(target_crew) then
    raise exception 'You''re not in this crew.';
  end if;

  insert into public.challenges (crew_id, title, description, starts_at, deadline, created_by)
  values (target_crew, btrim(challenge_title), btrim(coalesce(challenge_description, '')),
          new_starts_at, new_deadline, auth.uid())
  returning id into new_id;

  return new_id;
end;
$$;

create or replace function public.update_challenge(
  target_challenge uuid,
  challenge_title text,
  challenge_description text,
  new_starts_at timestamptz,
  new_deadline timestamptz
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.challenges;
begin
  select * into c from public.challenges where id = target_challenge for update;
  if not found or not private.is_challenge_setter(c) then
    raise exception 'Only the person who set this challenge can edit it.';
  end if;

  if c.status = 'canceled' then
    raise exception 'Canceled challenges can''t be edited.';
  end if;

  if c.status = 'published' then
    if now() >= c.deadline then
      raise exception 'This challenge is over, so it can''t be edited.';
    end if;
    if now() >= c.starts_at and new_starts_at <> c.starts_at then
      raise exception 'This challenge already started, so its start time can''t change.';
    end if;
    if new_deadline <= now() then
      raise exception 'The deadline has to be in the future.';
    end if;
  end if;

  update public.challenges
  set title       = btrim(challenge_title),
      description = btrim(coalesce(challenge_description, '')),
      starts_at   = new_starts_at,
      deadline    = new_deadline
  where id = target_challenge;
end;
$$;

create or replace function public.publish_challenge(target_challenge uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.challenges;
begin
  select * into c from public.challenges where id = target_challenge for update;
  if not found or not private.is_challenge_setter(c) then
    raise exception 'Only the person who set this challenge can publish it.';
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

  -- The one-open-challenge trigger runs here: first to publish wins.
  update public.challenges
  set status = 'published', published_at = now()
  where id = target_challenge;

  insert into public.challenge_participants (challenge_id, user_id)
  select target_challenge, m.user_id
  from public.crew_members m
  where m.crew_id = c.crew_id;

  perform private.set_audit('trick_video', 'Filmed the trick video');
  update public.challenge_participants
  set status = 'completed', completed_at = now(), marked_by = c.demo_uploaded_by
  where challenge_id = target_challenge and user_id = c.demo_uploaded_by;
end;
$$;

create or replace function public.set_challenge_demo(target_challenge uuid, new_video_path text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  uid        uuid := auth.uid();
  c          public.challenges;
  object_row storage.objects;
begin
  select * into c from public.challenges where id = target_challenge for update;
  if not found or not private.is_challenge_setter(c) then
    raise exception 'Only the person who set this challenge can change its trick video.';
  end if;

  if c.status = 'canceled' then
    raise exception 'Canceled challenges can''t be edited.';
  end if;
  if c.status = 'published' and (now() >= c.deadline or c.finalized_at is not null) then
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

  if c.status = 'published' then
    perform private.set_audit('trick_video', 'Filmed the trick video');
    update public.challenge_participants
    set status = 'completed', completed_at = now(), marked_by = uid
    where challenge_id = target_challenge and user_id = uid
      and status = 'pending' and not admin_override;
  end if;

  return case when c.demo_video_path is distinct from new_video_path then c.demo_video_path end;
end;
$$;

-- The setter can cancel (or discard) their own; admins can cancel any, as moderation.
create or replace function public.cancel_challenge(target_challenge uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.challenges;
begin
  select * into c from public.challenges where id = target_challenge for update;
  if not found
     or not (private.is_challenge_setter(c) or (c.status <> 'draft' and private.is_crew_admin(c.crew_id))) then
    raise exception 'Only the person who set this challenge or a crew admin can cancel it.';
  end if;

  if c.status = 'canceled' then
    raise exception 'This challenge is already canceled.';
  end if;
  if c.status = 'published' and (now() >= c.deadline or c.finalized_at is not null) then
    raise exception 'This challenge is over. Results are final.';
  end if;

  update public.challenges
  set status      = 'canceled',
      canceled_at = now(),
      canceled_by = auth.uid(),
      finalized_at = case when c.status = 'published' then now() end
  where id = target_challenge;

  perform private.set_audit('cancel', 'Challenge canceled — no Puffs');
  update public.challenge_participants
  set status = 'exempt'
  where challenge_id = target_challenge and status = 'pending' and not admin_override;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Trick video storage: the setter uploads to their challenge's demo/ folder.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.can_upload_demo(object_name text)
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
        and c.created_by = (select auth.uid())
        and private.is_crew_member(c.crew_id)
        and (c.status = 'draft' or (c.status = 'published' and now() < c.deadline))
    )
    else false
  end;
$$;

create or replace function private.can_delete_demo(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when private.is_uuid(split_part(object_name, '/', 1))
     and private.is_uuid(split_part(object_name, '/', 2))
     and split_part(object_name, '/', 3) = 'demo'
    then exists (
        select 1 from public.challenges c
        where c.id = split_part(object_name, '/', 2)::uuid
          and c.created_by = (select auth.uid())
      )
      and not exists (select 1 from public.challenges c where c.demo_video_path = object_name)
    else false
  end;
$$;

-- The two storage policies keep their original names ("Admins upload the trick
-- video…", "Admins delete unused trick videos"): Supabase doesn't allow renaming
-- policies on storage.objects from the SQL editor. They call the functions above,
-- so they now follow the setter rules.
