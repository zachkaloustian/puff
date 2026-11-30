-- Puff · emoji reactions on the challenge's trick video (same as on clips).
-- Run after 20261130000000_late_joiners.sql. Safe to re-run.
--
-- Same rules as submission_reactions: crew members only, one of each emoji per
-- person, toggled only through toggle_demo_reaction(), and cleared when the
-- trick video is replaced with a new one.

create table if not exists public.demo_reactions (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  emoji        text not null check (emoji in ('🔥', '🤯', '🤙', '💀', '👏')),
  created_at   timestamptz not null default now(),
  primary key (challenge_id, user_id, emoji)
);

create index if not exists demo_reactions_user_idx on public.demo_reactions (user_id);

revoke all on public.demo_reactions from anon, authenticated;
grant select on public.demo_reactions to authenticated;

alter table public.demo_reactions enable row level security;

drop policy if exists "Members read trick-video reactions in their crews" on public.demo_reactions;
create policy "Members read trick-video reactions in their crews"
  on public.demo_reactions for select to authenticated
  using (private.is_crew_member(private.challenge_crew(challenge_id)));

-- A replaced trick video is a new video: reactions to the old one don't carry over.
create or replace function private.clear_demo_reactions()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.demo_reactions where challenge_id = new.id;
  return new;
end;
$$;

revoke all on function private.clear_demo_reactions() from public;

drop trigger if exists challenges_clear_demo_reactions on public.challenges;
create trigger challenges_clear_demo_reactions
  after update of demo_video_path on public.challenges
  for each row when (old.demo_video_path is distinct from new.demo_video_path)
  execute function private.clear_demo_reactions();

-- Adds the reaction if it's not there, removes it if it is. Returns true if added.
create or replace function public.toggle_demo_reaction(target_challenge uuid, reaction text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  c  public.challenges;
begin
  if me is null then
    raise exception 'Sign in to react' using errcode = '42501';
  end if;
  select * into c from public.challenges where id = target_challenge;
  -- Unknown, unpublished and other crews' challenges all look the same.
  if not found or c.published_at is null or c.demo_video_path is null or not private.is_crew_member(c.crew_id) then
    raise exception 'Video not found' using errcode = 'P0002';
  end if;
  if reaction is null or reaction not in ('🔥', '🤯', '🤙', '💀', '👏') then
    raise exception 'Unknown reaction' using errcode = '22023';
  end if;

  delete from public.demo_reactions
  where challenge_id = target_challenge and user_id = me and emoji = reaction;
  if found then
    return false;
  end if;

  insert into public.demo_reactions (challenge_id, user_id, emoji)
  values (target_challenge, me, reaction);
  return true;
end;
$$;

revoke execute on function public.toggle_demo_reaction(uuid, text) from public, anon, authenticated;
grant execute on function public.toggle_demo_reaction(uuid, text) to authenticated;
