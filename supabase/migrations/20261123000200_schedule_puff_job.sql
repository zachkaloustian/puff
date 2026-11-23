-- Puff · scheduler for the automatic puff system (part 3).
-- Run after 20261123000100_automatic_puffs.sql.
--
-- Uses pg_cron, which is built into Supabase (Dashboard: Integrations → Cron).
-- Every minute it finalizes every challenge whose deadline (+ grace) has passed.
-- Running it more often than needed is harmless: already-finalized challenges are
-- skipped, and a missed run is caught up by the next one.
--
-- This file is safe to re-run: the extension is only created if missing, and
-- cron.schedule() with the same job name updates the existing job.
--
-- Verify (SQL editor):
--   select jobid, jobname, schedule, active from cron.job where jobname = 'puff-finalize-deadlines';
--   select status, start_time, end_time, return_message
--     from cron.job_run_details
--     where jobid = (select jobid from cron.job where jobname = 'puff-finalize-deadlines')
--     order by start_time desc limit 5;
--   select public.puff_system_status();
--
-- Turn it off:
--   select cron.unschedule('puff-finalize-deadlines');

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
-- Lets public.puff_system_status() read whether the job exists and is active.
grant select on all tables in schema cron to postgres;

select cron.schedule(
  'puff-finalize-deadlines',
  '* * * * *',
  $$ select private.finalize_due_challenges('cron') $$
);
