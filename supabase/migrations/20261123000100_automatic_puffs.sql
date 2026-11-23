-- Puff · automatic puff system (part 2). Run after 20261123000000_puff_status_values.sql.
--
-- The database is the only thing that decides outcomes. Each participant row
-- stores its status:
--   pending   → no qualifying clip yet, challenge not finalized
--   completed → a clip finished uploading before the deadline (set the moment it's
--               recorded), the person filmed the trick video, or an admin said so
--   puffed    → the challenge was finalized and there was no qualifying clip
--   exempt    → the challenge was canceled, or an admin excused them
--
-- Deadlines
--   • A clip qualifies if its file finished uploading before the deadline. The
--     upload time comes from Storage (storage.objects.created_at), not the app.
--   • Recording a clip (submit_video) is allowed for a short grace window after
--     the deadline, only for files that finished uploading before it — that
--     covers the moment between "upload done" and "saved".
--   • A challenge is finalized once deadline + grace has passed: every pending
--     participant becomes PUFFED (or COMPLETED if an on-time clip is on file).
--     After that, results only change through an audited admin correction.
--   • Timestamps are timestamptz (absolute instants), so time zones and daylight
--     saving time can't shift a deadline; comparisons are instant-to-instant.
--
-- Running it
--   • private.finalize_due_challenges() finalizes every overdue challenge. It's
--     idempotent (finalized challenges are skipped; rows are locked so overlapping
--     runs can't double-process) and it always reconciles everything overdue, so
--     a missed scheduler run is caught up by the next one.
--   • The scheduler is set up separately in 20261123000200_schedule_puff_job.sql.
--   • As a fallback, crew members' apps call finalize_challenge_if_due() when they
--     open an overdue challenge. It runs the same server-side logic.
--
-- Audit
--   • Every status change is written to participant_status_audit by a trigger,
--     with its source (submission, deadline, cancel, admin, trick_video, …),
--     reason, and who did it (null = the system).

-- ─────────────────────────────────────────────────────────────────────────────
-- Columns
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.challenges
  add column finalized_at timestamptz;

-- True when an admin set this status by hand: automatic processes leave it alone.
alter table public.challenge_participants
  add column admin_override boolean not null default false;

-- ─────────────────────────────────────────────────────────────────────────────
-- Settings
-- ─────────────────────────────────────────────────────────────────────────────
-- Time after the deadline during which an on-time upload can still be recorded,
-- and before which the challenge isn't finalized.
create function private.submission_grace()
returns interval
language sql immutable set search_path = ''
as $$ select interval '5 minutes' $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Audit trail
-- ─────────────────────────────────────────────────────────────────────────────
create table public.participant_status_audit (
  id           bigint generated always as identity primary key,
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  old_status   public.participant_status,
  new_status   public.participant_status not null,
  source       text not null check (
    source in ('submission', 'deadline', 'cancel', 'admin', 'trick_video', 'migration', 'manual')
  ),
  reason       text,
  -- Who made the change; null means the system (scheduler / automatic rules).
  changed_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);

create index participant_status_audit_challenge_idx
  on public.participant_status_audit (challenge_id, created_at desc);

revoke all on public.participant_status_audit from anon, authenticated;
grant select on public.participant_status_audit to authenticated;
alter table public.participant_status_audit enable row level security;

create policy "Members read status history in their crews"
  on public.participant_status_audit for select to authenticated
  using (private.is_crew_member(private.challenge_crew(challenge_id)));

-- Labels the next status change(s) in this transaction for the audit trigger.
create function private.set_audit(audit_source text, audit_reason text default null)
returns void
language plpgsql set search_path = ''
as $$
begin
  perform set_config('puff.audit_source', audit_source, true);
  perform set_config('puff.audit_reason', coalesce(audit_reason, ''), true);
end;
$$;

create function private.audit_participant_status()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status is not distinct from old.status
     and new.admin_override is not distinct from old.admin_override then
    return new;
  end if;

  insert into public.participant_status_audit
    (challenge_id, user_id, old_status, new_status, source, reason, changed_by)
  values (
    new.challenge_id,
    new.user_id,
    old.status,
    new.status,
    -- Anything not labelled (e.g. a hand edit in the SQL editor) is recorded as 'manual'.
    coalesce(nullif(current_setting('puff.audit_source', true), ''), 'manual'),
    nullif(current_setting('puff.audit_reason', true), ''),
    auth.uid()
  );
  return new;
end;
$$;

create trigger challenge_participants_audit_status
  after update of status, admin_override on public.challenge_participants
  for each row execute function private.audit_participant_status();

-- ─────────────────────────────────────────────────────────────────────────────
-- Finalizing deadlines
-- ─────────────────────────────────────────────────────────────────────────────
-- One row, updated on every run, so you can see the job is alive.
create table private.puff_job_heartbeat (
  id                   int primary key default 1 check (id = 1),
  last_run_at          timestamptz not null,
  last_source          text not null,
  last_finalized_count int not null,
  total_runs           bigint not null default 1
);

-- Finalizes one challenge if it's due. Returns how many people were puffed, or
-- null if there was nothing to do (not due, already finalized, not published).
create function private.finalize_challenge(target_challenge uuid)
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

-- What the scheduler runs. Safe to call any number of times, from anywhere.
-- Always processes every overdue challenge, so missed runs reconcile themselves.
create function private.finalize_due_challenges(run_source text default 'cron')
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  due       record;
  finalized int := 0;
begin
  for due in
    select id from public.challenges
    where status = 'published'
      and finalized_at is null
      and now() >= deadline + private.submission_grace()
    order by deadline
    for update skip locked -- another run is already on it
  loop
    if private.finalize_challenge(due.id) is not null then
      finalized := finalized + 1;
    end if;
  end loop;

  insert into private.puff_job_heartbeat (id, last_run_at, last_source, last_finalized_count)
  values (1, now(), run_source, finalized)
  on conflict (id) do update
  set last_run_at          = excluded.last_run_at,
      last_source          = excluded.last_source,
      last_finalized_count = excluded.last_finalized_count,
      total_runs           = private.puff_job_heartbeat.total_runs + 1;

  return finalized;
end;
$$;

revoke all on function
  private.submission_grace(),
  private.set_audit(text, text),
  private.audit_participant_status(),
  private.finalize_challenge(uuid),
  private.finalize_due_challenges(text)
from public;

-- Fallback any crew member's app can trigger: finalizes this challenge if it's
-- overdue. Same server-side rules; does nothing otherwise.
create function public.finalize_challenge_if_due(target_challenge uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_crew_member(private.challenge_crew(target_challenge)) then
    raise exception 'That challenge doesn''t exist.';
  end if;
  return private.finalize_challenge(target_challenge) is not null;
end;
$$;

-- Health check for the scheduler. Contains no crew data, so anyone can call it.
create function public.puff_system_status()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  job_active  boolean;
  job_found   boolean := false;
  last_run    timestamptz;
  last_source text;
  runs        bigint;
begin
  select h.last_run_at, h.last_source, h.total_runs into last_run, last_source, runs
  from private.puff_job_heartbeat h where h.id = 1;

  begin
    execute 'select active from cron.job where jobname = $1' into job_active using 'puff-finalize-deadlines';
    job_found := job_active is not null;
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
    'checked_at', now()
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Admin corrections
-- ─────────────────────────────────────────────────────────────────────────────
drop function if exists public.set_participant_completed(uuid, uuid, boolean);

-- new_status:
--   completed | puffed | exempt → set by hand (locked against automatic changes)
--   pending → hand control back to the automatic rules (only before finalizing)
create function public.admin_set_participant_status(
  target_challenge uuid,
  target_user uuid,
  new_status public.participant_status,
  reason text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c         public.challenges;
  on_time   timestamptz;
begin
  select * into c from public.challenges where id = target_challenge for update;
  if not found or not private.is_crew_admin(c.crew_id) then
    raise exception 'Only crew admins can do that.';
  end if;

  if c.status = 'draft' then
    raise exception 'Publish the challenge first.';
  end if;
  if target_user = auth.uid() then
    raise exception 'You can''t change your own status. Ask another admin.';
  end if;
  if char_length(btrim(coalesce(reason, ''))) < 3 then
    raise exception 'Add a short reason. It''s saved in the challenge history.';
  end if;
  if char_length(reason) > 280 then
    raise exception 'Keep the reason under 280 characters.';
  end if;
  if not exists (
    select 1 from public.challenge_participants
    where challenge_id = target_challenge and user_id = target_user
  ) then
    raise exception 'That skater isn''t part of this challenge.';
  end if;
  if c.status = 'canceled' and new_status = 'puffed' then
    raise exception 'Canceled challenges can''t give Puffs.';
  end if;

  perform private.set_audit('admin', btrim(reason));

  if new_status = 'pending' then
    if c.finalized_at is not null or c.status = 'canceled' then
      raise exception 'Results are final. Choose Completed, Puffed or Excused instead.';
    end if;
    -- Back to automatic: completed if an on-time clip is on file, otherwise pending.
    select s.submitted_at into on_time
    from public.challenge_submissions s
    where s.challenge_id = target_challenge and s.user_id = target_user and s.submitted_at < c.deadline;

    update public.challenge_participants
    set status         = (case when on_time is null then 'pending' else 'completed' end)::public.participant_status,
        completed_at   = on_time,
        marked_by      = null,
        admin_override = false
    where challenge_id = target_challenge and user_id = target_user;
  else
    update public.challenge_participants
    set status         = new_status,
        completed_at   = case when new_status = 'completed' then coalesce(completed_at, now()) end,
        marked_by      = case when new_status = 'completed' then auth.uid() end,
        admin_override = true
    where challenge_id = target_challenge and user_id = target_user;
  end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Existing functions, updated for stored outcomes (same signatures → same grants)
-- ─────────────────────────────────────────────────────────────────────────────

-- Recording a clip now completes the member automatically.
create or replace function public.submit_video(target_challenge uuid, new_video_path text, new_caption text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  uid        uuid := auth.uid();
  c          public.challenges;
  me         public.challenge_participants;
  object_row storage.objects;
  uploaded   timestamptz;
  previous   text;
begin
  if uid is null then
    raise exception 'You need to be signed in.';
  end if;

  -- Share lock: finalizing waits for this to finish (and vice versa).
  select * into c from public.challenges where id = target_challenge for share;
  if not found or not private.is_crew_member(c.crew_id) then
    raise exception 'That challenge doesn''t exist.';
  end if;

  select * into me from public.challenge_participants
  where challenge_id = target_challenge and user_id = uid
  for update;
  if not found then
    raise exception 'You joined after this challenge started, so you can''t submit to it.';
  end if;

  if c.status <> 'published' then
    raise exception 'This challenge isn''t live.';
  end if;
  if c.finalized_at is not null then
    raise exception 'Results for this challenge are final. A late clip doesn''t change them.';
  end if;
  if now() < c.starts_at then
    raise exception 'This challenge hasn''t started yet.';
  end if;
  if now() >= c.deadline + private.submission_grace() then
    raise exception 'The deadline has passed. Submissions are closed.';
  end if;

  if coalesce(split_part(new_video_path, '/', 1), '') <> c.crew_id::text
     or split_part(new_video_path, '/', 2) <> target_challenge::text
     or split_part(new_video_path, '/', 3) <> uid::text then
    raise exception 'That upload doesn''t belong to this challenge.';
  end if;

  select * into object_row
  from storage.objects o
  where o.bucket_id = 'challenge-videos' and o.name = new_video_path;
  if not found then
    raise exception 'The upload didn''t finish. Try again.';
  end if;

  -- When Storage finished receiving the file is what counts, not when it's saved here.
  uploaded := coalesce(object_row.created_at, now());
  if uploaded >= c.deadline then
    raise exception 'Your upload finished after the deadline, so it doesn''t count.';
  end if;

  select s.video_path into previous
  from public.challenge_submissions s
  where s.challenge_id = target_challenge and s.user_id = uid
  for update;

  insert into public.challenge_submissions
    (challenge_id, user_id, video_path, caption, content_type, size_bytes, submitted_at)
  values (
    target_challenge,
    uid,
    new_video_path,
    btrim(coalesce(new_caption, '')),
    coalesce(object_row.metadata ->> 'mimetype', 'video/mp4'),
    coalesce((object_row.metadata ->> 'size')::bigint, 1),
    uploaded
  )
  on conflict (challenge_id, user_id) do update
  set video_path   = excluded.video_path,
      caption      = excluded.caption,
      content_type = excluded.content_type,
      size_bytes   = excluded.size_bytes,
      submitted_at = excluded.submitted_at;

  -- An on-time clip completes the challenge, unless an admin has set this
  -- member's status by hand.
  if me.status = 'pending' and not me.admin_override then
    perform private.set_audit('submission', 'Clip submitted before the deadline');
    update public.challenge_participants
    set status = 'completed', completed_at = uploaded, marked_by = null
    where challenge_id = target_challenge and user_id = uid;
  end if;

  return case when previous is distinct from new_video_path then previous end;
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
  if not found or not private.is_crew_admin(c.crew_id) then
    raise exception 'Only crew admins can do that.';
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

-- Canceling marks everyone still pending EXEMPT and closes the challenge out.
create or replace function public.cancel_challenge(target_challenge uuid)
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
-- Status view: now just reports the stored status.
-- (Columns can only be added at the end, so the existing ones keep their order.)
-- ─────────────────────────────────────────────────────────────────────────────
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
  c.finalized_at
from public.challenge_participants p
join public.challenges c on c.id = p.challenge_id
left join public.profiles pr on pr.id = p.user_id;

-- ─────────────────────────────────────────────────────────────────────────────
-- Permissions
-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on function
  public.finalize_challenge_if_due(uuid),
  public.puff_system_status(),
  public.admin_set_participant_status(uuid, uuid, public.participant_status, text)
from public, anon, authenticated;

grant execute on function public.finalize_challenge_if_due(uuid) to authenticated;
grant execute on function public.puff_system_status() to anon, authenticated;
grant execute on function public.admin_set_participant_status(uuid, uuid, public.participant_status, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Bring existing data in line with the new rules (all audited)
-- ─────────────────────────────────────────────────────────────────────────────
-- Clips already submitted on time now count.
select private.set_audit('migration', 'Clip submitted before the deadline (existing data)');
update public.challenge_participants p
set status = 'completed', completed_at = s.submitted_at
from public.challenge_submissions s, public.challenges c
where s.challenge_id = p.challenge_id and s.user_id = p.user_id
  and c.id = p.challenge_id and c.status = 'published'
  and s.submitted_at < c.deadline
  and p.status = 'pending';

-- Canceled challenges: nobody pending gets puffed.
select private.set_audit('migration', 'Challenge was canceled (existing data)');
update public.challenge_participants p
set status = 'exempt'
from public.challenges c
where c.id = p.challenge_id and c.status = 'canceled' and p.status = 'pending';

update public.challenges
set finalized_at = coalesce(canceled_at, now())
where status = 'canceled' and published_at is not null and finalized_at is null;

-- Finalize anything already past its deadline.
select private.finalize_due_challenges('migration');
