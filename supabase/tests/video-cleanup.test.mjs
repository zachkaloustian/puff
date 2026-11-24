// Automatic video cleanup (20261127000000_video_cleanup.sql). Run with `npm test`.
//
// pg_net and Vault only exist on Supabase, so this file adds small stand-ins:
// net.http_delete records the request and (like the Storage API) removes the
// object, unless "Storage is down"; vault.decrypted_secrets is a plain table.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { createTestDb } from './harness.mjs'

const STUBS = `
  create schema net;
  create table net.requests (url text, headers jsonb);
  create table net.storage_down (down boolean);
  create function net.http_delete(url text, params jsonb default '{}', headers jsonb default '{}',
                                  timeout_milliseconds int default 5000)
  returns bigint language plpgsql as $$
  declare m text[] := regexp_match(url, '/storage/v1/object/([^/]+)/(.+)$');
  begin
    insert into net.requests values (url, headers);
    if not exists (select 1 from net.storage_down) then
      delete from storage.objects where bucket_id = m[1] and name = m[2];
    end if;
    return 1;
  end $$;

  create schema vault;
  create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
`

let t
before(async () => {
  t = await createTestDb()
  await t.db.exec(STUBS)
})
after(() => t.close())

const configure = (key = 'sb_secret_test') =>
  t.owner(
    `insert into vault.decrypted_secrets values ('puff_project_url', 'https://proj.supabase.co/'), ('puff_storage_key', $1)
     on conflict (name) do update set decrypted_secret = excluded.decrypted_secret`,
    [key],
  )
const unconfigure = () => t.owner(`delete from vault.decrypted_secrets`)
const run = async () => (await t.owner(`select private.cleanup_videos() as r`)).rows[0].r
const exists = async (bucket, name) =>
  (await t.owner(`select 1 from storage.objects where bucket_id = $1 and name = $2`, [bucket, name])).rows.length === 1
const requestsFor = async (name) =>
  (await t.owner(`select url, headers from net.requests where url like '%' || $1`, [name])).rows

/** A finished challenge with one clip (+ the trick video), that ended `ago` ago. */
async function finished(ago, { canceled = false } = {}) {
  const { admin, members, crew, challenge } = await t.liveChallenge({ memberCount: 2 })
  const clip = await t.submitClip(members[0], crew, challenge, 'landed it')
  if (canceled) await t.as(admin, `select public.cancel_challenge($1)`, [challenge])
  await t.advance(challenge, '2 days') // past the deadline
  await t.runPuffJob()
  await t.advance(challenge, ago)
  await t.owner(
    `update public.challenges set finalized_at = finalized_at - $2::interval, canceled_at = canceled_at - $2::interval
     where id = $1`,
    [challenge, ago],
  )
  const demo = (await t.owner(`select demo_video_path from public.challenges where id = $1`, [challenge])).rows[0].demo_video_path
  return { admin, members, crew, challenge, clip, demo }
}

beforeEach(async () => {
  await t.owner(`delete from net.storage_down`)
  await configure()
})

describe('video cleanup', () => {
  it('deletes clip and trick-video files of challenges that ended over 4 weeks ago, then marks them expired', async () => {
    const c = await finished('30 days')
    let r = await run()
    assert.equal(r.configured, true)
    assert.equal(await exists('challenge-videos', c.clip), false)
    assert.equal(await exists('challenge-videos', c.demo), false)

    // The next run sees the files are gone and records it.
    await run()
    const sub = (await t.owner(`select video_expired_at from public.challenge_submissions where video_path = $1`, [c.clip])).rows[0]
    const ch = (await t.owner(`select demo_expired_at from public.challenges where id = $1`, [c.challenge])).rows[0]
    assert.ok(sub.video_expired_at)
    assert.ok(ch.demo_expired_at)
  })

  it('keeps results, captions and reactions when the video expires', async () => {
    const c = await finished('30 days')
    const sub = (await t.owner(`select id from public.challenge_submissions where video_path = $1`, [c.clip])).rows[0].id
    await t.as(c.members[1], `select public.toggle_reaction($1, '🔥')`, [sub])
    await run()
    await run()
    const s = await t.statuses(c.challenge)
    assert.deepEqual([s[c.admin], s[c.members[0]], s[c.members[1]]], ['completed', 'completed', 'puffed'])
    const row = (await t.owner(`select caption from public.challenge_submissions where id = $1`, [sub])).rows[0]
    assert.equal(row.caption, 'landed it')
    assert.equal((await t.owner(`select count(*)::int as n from public.submission_reactions where submission_id = $1`, [sub])).rows[0].n, 1)
    const stats = await t.as(c.members[0], `select completed from public.crew_member_stats($1) where user_id = $2`, [c.crew, c.members[0]])
    assert.equal(stats.rows[0].completed, 1)
  })

  it('leaves recent and still-open challenges alone', async () => {
    const recent = await finished('7 days')
    const open = await t.liveChallenge()
    const openClip = await t.submitClip(open.members[0], open.crew, open.challenge)
    await run()
    await run()
    assert.equal(await exists('challenge-videos', recent.clip), true)
    assert.equal(await exists('challenge-videos', recent.demo), true)
    assert.equal(await exists('challenge-videos', openClip), true)
    assert.equal((await requestsFor(recent.clip)).length, 0)
  })

  it('cleans up canceled challenges the same way', async () => {
    const c = await finished('30 days', { canceled: true })
    await run()
    assert.equal(await exists('challenge-videos', c.clip), false)
  })

  it('deletes nothing until the Vault secrets are set, and says so', async () => {
    const c = await finished('30 days')
    await unconfigure()
    const r = await run()
    assert.equal(r.configured, false)
    assert.equal(r.delete_requests, 0)
    assert.equal(await exists('challenge-videos', c.clip), true)
    const sub = (await t.owner(`select video_expired_at from public.challenge_submissions where video_path = $1`, [c.clip])).rows[0]
    assert.equal(sub.video_expired_at, null, 'not marked while the file still exists')
  })

  it('retries when Storage didn’t delete the file, and only marks it once it’s really gone', async () => {
    const c = await finished('30 days')
    await t.owner(`insert into net.storage_down values (true)`)
    await run()
    await run()
    assert.equal(await exists('challenge-videos', c.clip), true)
    assert.equal(
      (await t.owner(`select video_expired_at from public.challenge_submissions where video_path = $1`, [c.clip])).rows[0].video_expired_at,
      null,
    )
    await t.owner(`delete from net.storage_down`)
    await run()
    await run()
    assert.equal(await exists('challenge-videos', c.clip), false)
    assert.ok(
      (await t.owner(`select video_expired_at from public.challenge_submissions where video_path = $1`, [c.clip])).rows[0].video_expired_at,
    )
  })

  it('removes leftover files nothing points to once they’re 2 days old', async () => {
    const { members, crew, challenge } = await t.liveChallenge()
    const u = members[0]
    const oldOrphan = await t.upload(u, `${crew}/${challenge}/${u}/${crypto.randomUUID()}.mov`)
    const newOrphan = await t.upload(u, `${crew}/${challenge}/${u}/${crypto.randomUUID()}.mov`)
    const oldPic = `${u}/${crypto.randomUUID()}.jpg`
    const currentPic = `${u}/${crypto.randomUUID()}.jpg`
    for (const p of [oldPic, currentPic]) {
      await t.as(u, `insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [p])
    }
    await t.as(u, `select public.set_avatar($1)`, [currentPic])
    await t.owner(
      `update storage.objects set created_at = now() - interval '3 days' where name = any($1)`,
      [[oldOrphan, oldPic, currentPic]],
    )
    await run()
    assert.equal(await exists('challenge-videos', oldOrphan), false)
    assert.equal(await exists('challenge-videos', newOrphan), true, 'might still be mid-upload')
    assert.equal(await exists('avatars', oldPic), false)
    assert.equal(await exists('avatars', currentPic), true, 'the picture in use stays')
  })

  it('sends a new-style secret key as apikey only, and a legacy key also as a Bearer token', async () => {
    const a = await finished('30 days')
    await run()
    const [req] = await requestsFor(a.clip)
    assert.match(req.url, /^https:\/\/proj\.supabase\.co\/storage\/v1\/object\/challenge-videos\//)
    assert.deepEqual(req.headers, { apikey: 'sb_secret_test' })

    await configure('eyJlegacy.jwt.key')
    const b = await finished('30 days')
    await run()
    const [legacy] = await requestsFor(b.clip)
    assert.deepEqual(legacy.headers, { apikey: 'eyJlegacy.jwt.key', Authorization: 'Bearer eyJlegacy.jwt.key' })
  })

  it('is not callable by app users', async () => {
    const { members } = await t.liveChallenge({ memberCount: 1 })
    assert.match(await t.errorOf(members[0], `select private.cleanup_videos()`), /permission denied/)
  })
})

describe('status check', () => {
  it('reports the cleanup job without any crew data', async () => {
    await configure()
    await run()
    const status = (await t.as(null, `select public.puff_system_status() as s`)).rows[0].s
    assert.equal(status.video_cleanup.configured, true)
    assert.ok(status.video_cleanup.last_run_at)
    assert.equal(status.video_cleanup.installed, false, 'no pg_cron in tests')
    assert.equal(status.scheduler_installed, false)
  })
})
