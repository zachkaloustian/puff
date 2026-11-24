-- Puff · automatic video cleanup, to stay inside Supabase's free storage.
-- Run after 20261126000000_anyone_sets_challenge.sql. Then run
-- 20261127000100_schedule_video_cleanup.sql and do the one-time key setup
-- described in README ("Automatic video cleanup").
--
-- What gets deleted
--   • Clip and trick-video FILES of challenges that ended more than 4 weeks ago
--     (finalized or canceled). Everything else stays: results, Puffs, stats,
--     streaks, captions, reactions. The app shows "clip expired" instead.
--   • Files nothing points to (a failed upload, a replaced clip or profile picture
--     whose delete didn't go through) once they're 2 days old.
--
-- How
--   Supabase only lets its Storage service delete files (a SQL DELETE on
--   storage.objects is blocked, and wouldn't remove the file anyway). So the
--   hourly job asks the Storage API to delete each file, via pg_net, using a
--   secret key kept in Supabase Vault. The key never leaves the database.
--   Each run first marks videos whose file is confirmed gone, then requests
--   deletes for the rest — so a failed request is simply retried next hour.

-- ─────────────────────────────────────────────────────────────────────────────
-- Columns: when a video's file was removed (null = still available)
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.challenge_submissions add column if not exists video_expired_at timestamptz;
alter table public.challenges            add column if not exists demo_expired_at  timestamptz;

-- ─────────────────────────────────────────────────────────────────────────────
-- Rules
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.video_retention()
returns interval language sql immutable set search_path = '' as $$ select interval '28 days' $$;

create or replace function private.orphan_grace()
returns interval language sql immutable set search_path = '' as $$ select interval '2 days' $$;

-- Challenges whose videos are past keeping: over (finalized or canceled) for the retention period.
create or replace function private.video_expired(c public.challenges)
returns boolean
language sql stable set search_path = ''
as $$
  select coalesce(c.finalized_at, c.canceled_at) is not null
     and greatest(c.deadline, coalesce(c.finalized_at, c.canceled_at)) < now() - private.video_retention();
$$;

-- One row, updated every run, so you can see the job is alive and what it did.
create table if not exists private.video_cleanup_heartbeat (
  id          int primary key default 1 check (id = 1),
  last_run_at timestamptz not null,
  last_result jsonb not null,
  total_runs  bigint not null default 1
);

-- Asks Storage to delete one file. False if the Vault secrets aren't set up yet.
create or replace function private.request_storage_delete(bucket text, object_name text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  project_url text;
  api_key     text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'puff_project_url';
  select decrypted_secret into api_key     from vault.decrypted_secrets where name = 'puff_storage_key';
  if project_url is null or api_key is null then
    return false;
  end if;

  perform net.http_delete(
    url     := format('%s/storage/v1/object/%s/%s', rtrim(project_url, '/'), bucket, object_name),
    headers := case
      -- New-style secret keys go in the apikey header only; legacy service_role JWTs also as Bearer.
      when api_key like 'sb_secret_%' then jsonb_build_object('apikey', api_key)
      else jsonb_build_object('apikey', api_key, 'Authorization', 'Bearer ' || api_key)
    end
  );
  return true;
end;
$$;

-- What the hourly job runs. Safe to run any number of times.
create or replace function private.cleanup_videos(max_requests int default 200)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  marked     int := 0;
  n          int;
  requested  int := 0;
  configured boolean := true;
  item       record;
  result     jsonb;
begin
  -- 1. Record videos whose file is gone (deleted by an earlier run).
  update public.challenge_submissions s
  set video_expired_at = now()
  from public.challenges c
  where c.id = s.challenge_id
    and s.video_expired_at is null
    and private.video_expired(c)
    and not exists (select 1 from storage.objects o where o.bucket_id = 'challenge-videos' and o.name = s.video_path);
  get diagnostics n = row_count;
  marked := marked + n;

  update public.challenges c
  set demo_expired_at = now()
  where c.demo_video_path is not null
    and c.demo_expired_at is null
    and private.video_expired(c)
    and not exists (select 1 from storage.objects o where o.bucket_id = 'challenge-videos' and o.name = c.demo_video_path);
  get diagnostics n = row_count;
  marked := marked + n;

  -- 2. Ask Storage to delete the files that should go.
  for item in
    -- Expired clips and trick videos.
    select 'challenge-videos' as bucket, o.name
    from storage.objects o
    where o.bucket_id = 'challenge-videos'
      and (
        exists (select 1 from public.challenge_submissions s join public.challenges c on c.id = s.challenge_id
                where s.video_path = o.name and private.video_expired(c))
        or exists (select 1 from public.challenges c where c.demo_video_path = o.name and private.video_expired(c))
      )
    union all
    -- Video files nothing points to.
    select 'challenge-videos', o.name
    from storage.objects o
    where o.bucket_id = 'challenge-videos'
      and o.created_at < now() - private.orphan_grace()
      and not exists (select 1 from public.challenge_submissions s where s.video_path = o.name)
      and not exists (select 1 from public.challenges c where c.demo_video_path = o.name)
    union all
    -- Profile pictures nobody uses.
    select 'avatars', o.name
    from storage.objects o
    where o.bucket_id = 'avatars'
      and o.created_at < now() - private.orphan_grace()
      and not exists (select 1 from public.profiles p where p.avatar_path = o.name)
    limit max_requests
  loop
    if not private.request_storage_delete(item.bucket, item.name) then
      configured := false;
      exit;
    end if;
    requested := requested + 1;
  end loop;

  result := jsonb_build_object('marked_expired', marked, 'delete_requests', requested, 'configured', configured);

  insert into private.video_cleanup_heartbeat (id, last_run_at, last_result)
  values (1, now(), result)
  on conflict (id) do update
  set last_run_at = excluded.last_run_at,
      last_result = excluded.last_result,
      total_runs  = private.video_cleanup_heartbeat.total_runs + 1;

  return result;
end;
$$;

revoke all on function
  private.video_retention(),
  private.orphan_grace(),
  private.video_expired(public.challenges),
  private.request_storage_delete(text, text),
  private.cleanup_videos(int)
from public;

-- ─────────────────────────────────────────────────────────────────────────────
-- Health check: the existing status now also reports the cleanup job.
-- Still contains no crew data (only times and counts), so anyone can call it.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.puff_system_status()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  job_active     boolean;
  job_found      boolean := false;
  cleanup_active boolean;
  last_run       timestamptz;
  last_source    text;
  runs           bigint;
  cleanup        private.video_cleanup_heartbeat;
begin
  select h.last_run_at, h.last_source, h.total_runs into last_run, last_source, runs
  from private.puff_job_heartbeat h where h.id = 1;
  select * into cleanup from private.video_cleanup_heartbeat where id = 1;

  begin
    execute 'select active from cron.job where jobname = $1' into job_active using 'puff-finalize-deadlines';
    job_found := job_active is not null;
    execute 'select active from cron.job where jobname = $1' into cleanup_active using 'puff-video-cleanup';
  exception when undefined_table or invalid_schema_name or insufficient_privilege then
    job_found := false;
  end;

  return jsonb_build_object(
    'scheduler_installed', job_found,
    'scheduler_active', coalesce(job_active, false),
    'last_run_at', last_run,
    'last_run_source', last_source,
    'total_runs', coalesce(runs, 0),
    'overdue_challenges', (
      select count(*) from public.challenges
      where status = 'published' and finalized_at is null
        and now() >= deadline + private.submission_grace()
    ),
    'video_cleanup', jsonb_build_object(
      'installed', cleanup_active is not null,
      'active', coalesce(cleanup_active, false),
      'last_run_at', cleanup.last_run_at,
      'configured', coalesce((cleanup.last_result ->> 'configured')::boolean, false),
      'last_delete_requests', coalesce((cleanup.last_result ->> 'delete_requests')::int, 0),
      'total_runs', coalesce(cleanup.total_runs, 0)
    ),
    'checked_at', now()
  );
end;
$$;
