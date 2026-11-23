-- Puff · crew stats (totals, streaks, completion %) and emoji reactions on clips.
-- Run after the automatic puff migrations (20261123…). Safe to run once.
--
-- How the stats are calculated (one definition, used by every screen)
--   • Only a member's stored status counts, so admin corrections are already
--     included: when an admin changes a status, the stats change with it.
--   • Canceled challenges are left out completely: no makes, no Puffs, no effect
--     on streaks. They only show up in the "exempt" count.
--   • A result is "decided" when it is COMPLETED or PUFFED.
--       – EXEMPT (excused by an admin) is never a penalty: it doesn't count as a
--         make, a Puff, or a break in a streak.
--       – PENDING (challenge still open, no clip yet) doesn't count yet.
--       – Challenges from before someone joined don't exist for them (no row).
--   • completed      = number of COMPLETED results.
--   • puffs          = number of PUFFED results.
--   • completion_pct = completed / (completed + puffs) × 100, rounded to a whole
--                      number. Null when there are no decided results yet.
--   • Streaks walk the decided results in deadline order (ties: start time, id):
--       – current_streak = COMPLETED results in a row, counting back from the
--                          most recent one, stopping at the first PUFF.
--       – longest_streak = the longest run of COMPLETED results with no PUFF in
--                          between, ever.

-- ─────────────────────────────────────────────────────────────────────────────
-- Stats
-- ─────────────────────────────────────────────────────────────────────────────
-- SECURITY INVOKER: the caller's RLS applies, and it refuses non-members outright.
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
  last_result_at timestamptz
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
    (select max(r.deadline) from results r where r.user_id = m.user_id)
  from public.crew_members m
  join public.profiles pr on pr.id = m.user_id
  left join totals t on t.user_id = m.user_id
  where m.crew_id = target_crew;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Reactions: one row per (clip, person, emoji). Toggled through the function below.
-- ─────────────────────────────────────────────────────────────────────────────
create table public.submission_reactions (
  submission_id uuid not null references public.challenge_submissions (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  emoji         text not null check (emoji in ('🔥', '🤯', '🤙', '💀', '👏')),
  created_at    timestamptz not null default now(),
  primary key (submission_id, user_id, emoji)
);

create index submission_reactions_user_idx on public.submission_reactions (user_id);

create function private.submission_crew(target_submission uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select c.crew_id
  from public.challenge_submissions s
  join public.challenges c on c.id = s.challenge_id
  where s.id = target_submission;
$$;

revoke all on function private.submission_crew(uuid) from public;
grant execute on function private.submission_crew(uuid) to authenticated;

revoke all on public.submission_reactions from anon, authenticated;
grant select on public.submission_reactions to authenticated;

alter table public.submission_reactions enable row level security;

create policy "Members read reactions in their crews"
  on public.submission_reactions for select to authenticated
  using (private.is_crew_member(private.submission_crew(submission_id)));

-- A replaced clip is a new video: reactions to the old one don't carry over.
create function private.clear_reactions_on_new_clip()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.submission_reactions where submission_id = new.id;
  return new;
end;
$$;

revoke all on function private.clear_reactions_on_new_clip() from public;

create trigger challenge_submissions_clear_reactions
  after update of video_path on public.challenge_submissions
  for each row when (old.video_path is distinct from new.video_path)
  execute function private.clear_reactions_on_new_clip();

-- Adds the reaction if it's not there, removes it if it is. Returns true if added.
create function public.toggle_reaction(target_submission uuid, reaction text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  crew uuid := private.submission_crew(target_submission);
begin
  if me is null then
    raise exception 'Sign in to react' using errcode = '42501';
  end if;
  -- Unknown clip and someone else's crew look the same, so nothing leaks.
  if crew is null or not private.is_crew_member(crew) then
    raise exception 'Clip not found' using errcode = 'P0002';
  end if;
  if reaction is null or reaction not in ('🔥', '🤯', '🤙', '💀', '👏') then
    raise exception 'Unknown reaction' using errcode = '22023';
  end if;

  delete from public.submission_reactions
  where submission_id = target_submission and user_id = me and emoji = reaction;
  if found then
    return false;
  end if;

  insert into public.submission_reactions (submission_id, user_id, emoji)
  values (target_submission, me, reaction);
  return true;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Permissions
-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on function
  public.crew_member_stats(uuid),
  public.toggle_reaction(uuid, text)
from public, anon, authenticated;

grant execute on function public.crew_member_stats(uuid) to authenticated;
grant execute on function public.toggle_reaction(uuid, text) to authenticated;
