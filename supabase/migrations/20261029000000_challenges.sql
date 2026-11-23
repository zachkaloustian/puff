-- Puff · weekly challenges and participation.
-- Requires 20261028000000_profiles_crews.sql.
--
-- Model
--   • A challenge is stored as draft → published, or canceled.
--     Whether a published challenge is scheduled / active / closed is derived from
--     starts_at and deadline, so nothing has to run on a timer.
--   • Only one published challenge can be open (deadline not yet passed) per crew,
--     and published challenges in a crew never overlap. Enforced by a trigger, so it
--     holds no matter who writes to the table.
--   • Publishing locks in the participants: everyone in the crew at that moment.
--   • A participant row stores only what a person did ('pending' or 'completed').
--     PUFFED is never stored: it's derived when the deadline passes without a make.
--     Canceled challenges are EXEMPT — nobody is puffed.
--   • challenge_participants (challenge_id, user_id) is the anchor future video
--     submissions will reference.
--   • All timestamps are timestamptz (absolute instants, stored as UTC). The app
--     converts to and from the viewer's local time.
--   • Clients can only read. Every write goes through the admin-checked functions
--     at the bottom of this file.

-- ─────────────────────────────────────────────────────────────────────────────
-- Tables
-- ─────────────────────────────────────────────────────────────────────────────
create type public.challenge_status as enum ('draft', 'published', 'canceled');
create type public.participant_status as enum ('pending', 'completed');

create table public.challenges (
  id           uuid primary key default gen_random_uuid(),
  crew_id      uuid not null references public.crews (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 2 and 80),
  description  text not null default '' check (char_length(description) <= 1000),
  starts_at    timestamptz not null,
  deadline     timestamptz not null,
  status       public.challenge_status not null default 'draft',
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  published_at timestamptz,
  canceled_at  timestamptz,
  canceled_by  uuid references public.profiles (id) on delete set null,

  constraint challenges_deadline_after_start check (deadline > starts_at),
  constraint challenges_published_has_timestamp check (status <> 'published' or published_at is not null),
  constraint challenges_draft_unpublished check (status <> 'draft' or published_at is null),
  constraint challenges_canceled_has_timestamp check ((status = 'canceled') = (canceled_at is not null))
);

create index challenges_crew_starts_idx on public.challenges (crew_id, starts_at desc);

create table public.challenge_participants (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  status       public.participant_status not null default 'pending',
  completed_at timestamptz,
  -- Who confirmed the make. Today an admin; later, the reviewer of a video submission.
  marked_by    uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (challenge_id, user_id),

  constraint challenge_participants_completed_has_timestamp
    check ((status = 'completed') = (completed_at is not null))
);

create index challenge_participants_user_idx on public.challenge_participants (user_id);

create trigger challenges_set_updated_at
  before update on public.challenges
  for each row execute function private.set_updated_at();

create trigger challenge_participants_set_updated_at
  before update on public.challenge_participants
  for each row execute function private.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- One open challenge per crew
-- ─────────────────────────────────────────────────────────────────────────────
create function private.enforce_one_open_challenge()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status <> 'published' then
    return new;
  end if;

  -- Serialize publishes within a crew so two admins can't both slip one in.
  perform 1 from public.crews where id = new.crew_id for update;

  if exists (
    select 1 from public.challenges other
    where other.crew_id = new.crew_id
      and other.id <> new.id
      and other.status = 'published'
      and (
        other.deadline > now()                                                -- still open or upcoming
        or (other.starts_at < new.deadline and new.starts_at < other.deadline) -- overlapping dates
      )
  ) then
    raise exception 'Only one challenge can run at a time. Cancel the current one or wait for its deadline.';
  end if;

  return new;
end;
$$;

create trigger challenges_one_open
  before insert or update of status, starts_at, deadline on public.challenges
  for each row execute function private.enforce_one_open_challenge();

-- ─────────────────────────────────────────────────────────────────────────────
-- Helpers
-- ─────────────────────────────────────────────────────────────────────────────
create function private.challenge_crew(target_challenge uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select crew_id from public.challenges where id = target_challenge;
$$;

revoke all on function private.challenge_crew(uuid) from public;
revoke all on function private.enforce_one_open_challenge() from public;
grant execute on function private.challenge_crew(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Privileges + Row Level Security (read-only for clients)
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on public.challenges, public.challenge_participants from anon, authenticated;
grant select on public.challenges, public.challenge_participants to authenticated;

alter table public.challenges             enable row level security;
alter table public.challenge_participants enable row level security;

-- Members see published (and canceled-after-publish) challenges. Admins also see drafts.
create policy "Members read their crew's challenges"
  on public.challenges for select to authenticated
  using (
    private.is_crew_member(crew_id)
    and (published_at is not null or private.is_crew_admin(crew_id))
  );

-- Participant rows only exist for published challenges.
create policy "Members read participation in their crews"
  on public.challenge_participants for select to authenticated
  using (private.is_crew_member(private.challenge_crew(challenge_id)));

-- ─────────────────────────────────────────────────────────────────────────────
-- Status view. security_invoker = the caller's RLS applies to every table it reads.
-- effective_status: completed | pending | puffed | exempt
-- ─────────────────────────────────────────────────────────────────────────────
create view public.challenge_participant_statuses
with (security_invoker = true)
as
select
  p.challenge_id,
  c.crew_id,
  p.user_id,
  p.status,
  p.completed_at,
  p.marked_by,
  (case
    when p.status = 'completed' then 'completed'
    when c.status = 'canceled'  then 'exempt'
    when now() >= c.deadline    then 'puffed'
    else 'pending'
  end)::text as effective_status,
  c.status as challenge_status,
  c.starts_at,
  c.deadline,
  -- Null when the person has left the crew (their profile is no longer visible).
  pr.username,
  pr.display_name
from public.challenge_participants p
join public.challenges c on c.id = p.challenge_id
left join public.profiles pr on pr.id = p.user_id;

revoke all on public.challenge_participant_statuses from anon, authenticated;
grant select on public.challenge_participant_statuses to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- App functions (admin-only writes)
-- ─────────────────────────────────────────────────────────────────────────────
create function public.create_challenge(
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
  if not private.is_crew_admin(target_crew) then
    raise exception 'Only crew admins can do that.';
  end if;

  insert into public.challenges (crew_id, title, description, starts_at, deadline, created_by)
  values (target_crew, btrim(challenge_title), btrim(coalesce(challenge_description, '')),
          new_starts_at, new_deadline, auth.uid())
  returning id into new_id;

  return new_id;
end;
$$;

create function public.update_challenge(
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
  if not found or not private.is_crew_admin(c.crew_id) then
    raise exception 'Only crew admins can do that.';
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

create function public.publish_challenge(target_challenge uuid)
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
end;
$$;

create function public.cancel_challenge(target_challenge uuid)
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

  if c.status = 'canceled' then
    raise exception 'This challenge is already canceled.';
  end if;
  -- Once the deadline passes, results (including Puffs) are final.
  if c.status = 'published' and now() >= c.deadline then
    raise exception 'This challenge is over. Results are final.';
  end if;

  update public.challenges
  set status = 'canceled', canceled_at = now(), canceled_by = auth.uid()
  where id = target_challenge;
end;
$$;

-- Until video submissions exist, an admin confirms who landed it.
create function public.set_participant_completed(target_challenge uuid, target_user uuid, completed boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.challenges;
begin
  select * into c from public.challenges where id = target_challenge;
  if not found or not private.is_crew_admin(c.crew_id) then
    raise exception 'Only crew admins can do that.';
  end if;

  if c.status <> 'published' then
    raise exception 'Only live challenges can be updated.';
  end if;
  if now() < c.starts_at then
    raise exception 'This challenge hasn''t started yet.';
  end if;
  if now() >= c.deadline then
    raise exception 'The deadline has passed. Results are final.';
  end if;

  update public.challenge_participants
  set status       = (case when completed then 'completed' else 'pending' end)::public.participant_status,
      completed_at = case when completed then now() end,
      marked_by    = case when completed then auth.uid() end
  where challenge_id = target_challenge and user_id = target_user;

  if not found then
    raise exception 'That skater isn''t part of this challenge.';
  end if;
end;
$$;

revoke execute on function
  public.create_challenge(uuid, text, text, timestamptz, timestamptz),
  public.update_challenge(uuid, text, text, timestamptz, timestamptz),
  public.publish_challenge(uuid),
  public.cancel_challenge(uuid),
  public.set_participant_completed(uuid, uuid, boolean)
from public, anon, authenticated;

grant execute on function
  public.create_challenge(uuid, text, text, timestamptz, timestamptz),
  public.update_challenge(uuid, text, text, timestamptz, timestamptz),
  public.publish_challenge(uuid),
  public.cancel_challenge(uuid),
  public.set_participant_completed(uuid, uuid, boolean)
to authenticated;
