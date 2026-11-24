-- Puff · schedule the video cleanup (part 2 of 2).
-- Run after 20261127000000_video_cleanup.sql. Safe to re-run.
--
-- pg_net lets the database make HTTP requests (here: delete requests to Storage).
-- The job runs at minute 17 of every hour. Until the Vault secrets exist (see
-- README → "Automatic video cleanup") it only records expired videos and
-- reports configured = false; it never deletes anything without them.
--
-- Check it:
--   select * from private.video_cleanup_heartbeat;
-- Turn it off:
--   select cron.unschedule('puff-video-cleanup');

create extension if not exists pg_net;

select cron.schedule(
  'puff-video-cleanup',
  '17 * * * *',
  $$ select private.cleanup_videos() $$
);
