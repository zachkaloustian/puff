-- Puff · WIPE ALL APP DATA — for starting fresh before launch.
--
-- ⚠ PERMANENT. There is no undo.
--
-- Deletes: every account (sign-ins included), profile, crew, membership, invite code,
--          challenge, participant status, Puff, clip record, reaction, and status history.
-- Keeps:   all tables, security rules and functions, storage buckets and their rules,
--          and the scheduled Puff timer. The app works exactly as before, just empty.
--
-- This does NOT delete the video and picture FILES. Do that first in the dashboard:
--   Storage → challenge-videos → ⋯ → Empty bucket
--   Storage → avatars          → ⋯ → Empty bucket
--
-- This file is not a migration: it lives outside supabase/migrations on purpose,
-- so it never runs when setting up a database. Run it by hand in the SQL Editor.

begin;

-- Crews take their memberships and challenges with them; challenges take their
-- participants, clips, reactions and status history.
delete from public.crews;

-- Accounts take their profiles (and anything else of theirs) with them.
delete from auth.users;

commit;

-- Everything below should be 0.
select
  (select count(*) from auth.users)                       as accounts,
  (select count(*) from public.profiles)                  as profiles,
  (select count(*) from public.crews)                     as crews,
  (select count(*) from public.challenges)                as challenges,
  (select count(*) from public.challenge_participants)     as participants,
  (select count(*) from public.challenge_submissions)     as clips,
  (select count(*) from public.submission_reactions)      as reactions,
  (select count(*) from public.participant_status_audit)  as history;
