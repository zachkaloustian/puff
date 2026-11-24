// Test harness: an in-memory Postgres (PGlite) with small stand-ins for the parts
// of Supabase the migrations depend on (auth.users / auth.uid(), the anon and
// authenticated roles, and Storage's buckets/objects tables), plus every
// migration in supabase/migrations applied in order.
//
// The pg_cron scheduling migrations are skipped: pg_cron only exists on real
// Postgres/Supabase. Tests call private.finalize_due_challenges() directly —
// the exact statement the scheduled job runs.

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations')
const NEEDS_PG_CRON = /schedule_puff_job|schedule_video_cleanup/

const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;

  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;

  -- Supabase grants everything on new public objects to anon/authenticated by default.
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;

  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner_id text default (auth.uid())::text,
    metadata jsonb,
    created_at timestamptz default now(),
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  grant select on storage.buckets to anon, authenticated;
`

/**
 * @param {{ before?: string }} options  `before`: only apply migrations whose file
 *   name sorts before this prefix (call applyRemainingMigrations() later) — used to
 *   test upgrading a database that already has data.
 */
export async function createTestDb({ before } = {}) {
  const db = new PGlite()
  await db.exec(SUPABASE_STUBS)
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql') && !NEEDS_PG_CRON.test(f))
    .sort()
  const t = new TestDb(db, files)
  await t.applyMigrations((f) => !before || f < before)
  return t
}

export class TestDb {
  constructor(db, migrations) {
    this.db = db
    this.migrations = migrations
    this.applied = new Set()
  }

  async applyMigrations(include = () => true) {
    // One exec per file = one transaction per file, like running them one by one in the SQL editor.
    for (const file of this.migrations) {
      if (this.applied.has(file) || !include(file)) continue
      await this.db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'))
      this.applied.add(file)
    }
  }

  applyRemainingMigrations() {
    return this.applyMigrations()
  }

  /** Run SQL as a signed-in user (uid) or signed out (null), with RLS and grants applied. */
  async as(uid, sql, params = []) {
    await this.db.exec(
      `reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${uid ? 'authenticated' : 'anon'};`,
    )
    try {
      return await this.db.query(sql, params)
    } finally {
      await this.db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
    }
  }

  async one(uid, sql, params) {
    return (await this.as(uid, sql, params)).rows[0]
  }

  /** Run SQL as the database owner (like the scheduler or the SQL editor). */
  async owner(sql, params = []) {
    return this.db.query(sql, params)
  }

  /** The error message from running SQL as uid; throws if it unexpectedly succeeds. */
  async errorOf(uid, sql, params = []) {
    try {
      await this.as(uid, sql, params)
    } catch (e) {
      return e.message
    }
    throw new Error(`Expected an error from: ${sql}`)
  }

  async signUp(username) {
    const { rows } = await this.db.query(
      `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
      [`${username}@example.com`, { username, display_name: username }],
    )
    return rows[0].id
  }

  /** Simulates a finished Storage upload by that user (subject to storage policies). */
  async upload(uid, path, size = 1_000_000) {
    await this.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('challenge-videos', $1, $2)`, [
      path,
      { size, mimetype: 'video/quicktime' },
    ])
    return path
  }

  /**
   * Moves a challenge `interval` into the past — equivalent to the clock moving
   * forward by that much. Shifts every timestamp the deadline logic compares
   * (challenge dates, upload times, submission and completion times).
   */
  async advance(challengeId, interval) {
    await this.db.query(
      `update public.challenges
         set starts_at = starts_at - $2::interval, deadline = deadline - $2::interval,
             published_at = published_at - $2::interval
       where id = $1`,
      [challengeId, interval],
    )
    await this.db.query(
      `update public.challenge_submissions set submitted_at = submitted_at - $2::interval where challenge_id = $1`,
      [challengeId, interval],
    )
    await this.db.query(
      `update public.challenge_participants set completed_at = completed_at - $2::interval where challenge_id = $1`,
      [challengeId, interval],
    )
    await this.db.query(
      `update storage.objects set created_at = created_at - $2::interval where split_part(name, '/', 2) = $1::text`,
      [challengeId, interval],
    )
  }

  /** What the scheduled job runs. Returns how many challenges it finalized. */
  async runPuffJob(source = 'cron') {
    return (await this.db.query(`select private.finalize_due_challenges($1) as n`, [source])).rows[0].n
  }

  async statuses(challengeId) {
    const { rows } = await this.db.query(
      `select user_id, status::text from public.challenge_participants where challenge_id = $1`,
      [challengeId],
    )
    return Object.fromEntries(rows.map((r) => [r.user_id, r.status]))
  }

  async audit(challengeId) {
    const { rows } = await this.db.query(
      `select user_id, old_status::text, new_status::text, source, reason, changed_by
         from public.participant_status_audit where challenge_id = $1 order by id`,
      [challengeId],
    )
    return rows
  }

  /**
   * A crew with an admin and `memberCount` members, and a published challenge
   * (trick video attached) that started an hour ago and ends `deadlineIn` from now.
   */
  async liveChallenge({ memberCount = 2, deadlineIn = '1 day' } = {}) {
    const tag = Math.random().toString(36).slice(2, 8)
    const admin = await this.signUp(`admin_${tag}`)
    const members = []
    for (let i = 0; i < memberCount; i++) members.push(await this.signUp(`m${i}_${tag}`))

    const crew = (await this.one(admin, `select public.create_crew('Crew ${tag}') as id`)).id
    const code = (await this.one(admin, `select invite_code from public.crews where id = $1`, [crew])).invite_code
    for (const m of members) await this.as(m, `select public.join_crew($1)`, [code])

    const challenge = (
      await this.one(
        admin,
        `select public.create_challenge($1, 'Kickflip the 5', '', now() - interval '1 hour', now() + $2::interval) as id`,
        [crew, deadlineIn],
      )
    ).id
    const demo = await this.upload(admin, `${crew}/${challenge}/demo/${crypto.randomUUID()}.mov`)
    await this.as(admin, `select public.set_challenge_demo($1, $2)`, [challenge, demo])
    await this.as(admin, `select public.publish_challenge($1)`, [challenge])

    return { admin, members, crew, challenge }
  }

  /** Uploads a clip for `uid` and records it with submit_video. Returns the path. */
  async submitClip(uid, crew, challenge, caption = '') {
    const path = await this.upload(uid, `${crew}/${challenge}/${uid}/${crypto.randomUUID()}.mov`)
    await this.as(uid, `select public.submit_video($1, $2, $3)`, [challenge, path, caption])
    return path
  }

  close() {
    return this.db.close()
  }
}
