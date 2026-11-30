-- Puff · people who join mid-challenge take part in it.
-- Run after 20261127000100_schedule_video_cleanup.sql. Safe to re-run.
--
-- Before: a challenge's participants were locked in when it was published, so
-- anyone joining the crew afterwards couldn't take part until the next one.
-- Now:
--   • Joining the crew adds you to its open challenge (upcoming or live).
--   • Joined before it starts → normal rules (you get the whole window).
--   • Joined after it started → "joined late": an on-time clip still makes you
--     COMPLETED, but missing the deadline makes you EXEMPT instead of PUFFED,
--     since you had less time. Admins can still correct it either way.
--   • Members already left out of today's open challenge are added now, as late.

alter table public.challenge_participants
  add column if not exists joined_late boolean not null default false;

-- Adds a member to their crew's open challenges (not past, not canceled, not finalized).
create or replace function private.add_to_open_challenges(target_crew uuid, member uuid)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.challenge_participants (challenge_id, user_id, joined_late)
  select c.id, member, now() >= c.starts_at
  from public.challenges c
  where c.crew_id = target_crew
    and c.status = 'published'
    and c.finalized_at is null
    and now() < c.deadline
  on conflict (challenge_id, user_id) do nothing;
$$;

revoke all on function private.add_to_open_challenges(uuid, uuid) from public;

create or replace function public.join_crew(code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid    uuid := auth.uid();
  target uuid;
begin
  if uid is null then
    raise exception 'You need to be signed in.';
  end if;

  select id into target
  from public.crews
  where invite_code = upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));

  if target is null then
    raise exception 'That invite code doesn''t match any crew.';
  end if;

  insert into public.crew_members (crew_id, user_id)
  values (target, uid)
  on conflict do nothing;

  perform private.add_to_open_challenges(target, uid);

  return target;
end;
$$;

-- Same as before, except late joiners without a clip are excused, not puffed.
create or replace function private.finalize_challenge(target_challenge uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  c      public.challenges;
  puffed int;
begin
  select * into c from public.challenges where id = target_challenge for update;
  if not found
     or c.status <> 'published'
     or c.finalized_at is not null
     or now() < c.deadline + private.submission_grace() then
    return null;
  end if;

  -- Safety net: an on-time clip that somehow isn't reflected yet still counts.
  perform private.set_audit('submission', 'Clip submitted before the deadline');
  update public.challenge_participants p
  set status = 'completed', completed_at = s.submitted_at, marked_by = null
  from public.challenge_submissions s
  where p.challenge_id = c.id
    and s.challenge_id = c.id
    and s.user_id = p.user_id
    and s.submitted_at < c.deadline
    and p.status = 'pending'
    and not p.admin_override;

  perform private.set_audit('deadline', 'Joined after the challenge started — no Puff');
  update public.challenge_participants
  set status = 'exempt'
  where challenge_id = c.id
    and status = 'pending'
    and joined_late
    and not admin_override;

  perform private.set_audit('deadline', 'No qualifying clip before the deadline');
  update public.challenge_participants
  set status = 'puffed'
  where challenge_id = c.id
    and status = 'pending'
    and not admin_override;
  get diagnostics puffed = row_count;

  update public.challenges set finalized_at = now() where id = c.id;
  return puffed;
end;
$$;

-- Status view: add joined_late at the end (columns can only be appended).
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
  pr.avatar_path,
  p.joined_late
from public.challenge_participants p
join public.challenges c on c.id = p.challenge_id
left join public.profiles pr on pr.id = p.user_id;

-- Catch up: everyone already in a crew joins its open challenges.
do $$
declare
  m record;
begin
  for m in select crew_id, user_id from public.crew_members loop
    perform private.add_to_open_challenges(m.crew_id, m.user_id);
  end loop;
end;
$$;
