// Automatic puff system: deadlines, submissions, cancellation, corrections, and
// the scheduled job. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createTestDb } from './harness.mjs'

let t
before(async () => {
  t = await createTestDb()
})
after(() => t.close())

const pastGrace = '6 minutes' // deadline + grace has passed

describe('on-time submissions', () => {
  it('marks a member COMPLETED the moment an on-time clip is recorded', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    const [m0, m1] = members

    await t.submitClip(m0, crew, challenge, 'landed it')

    const s = await t.statuses(challenge)
    assert.equal(s[m0], 'completed')
    assert.equal(s[m1], 'pending', 'others stay pending before the deadline')
    assert.equal(s[admin], 'completed', 'the trick-video uploader is completed')

    const entry = (await t.audit(challenge)).find((a) => a.user_id === m0)
    assert.deepEqual(
      { from: entry.old_status, to: entry.new_status, source: entry.source, by: entry.changed_by },
      { from: 'pending', to: 'completed', source: 'submission', by: m0 }, // their own submission
    )
  })

  it('stamps completion with the time Storage received the file', async () => {
    const { members, crew, challenge } = await t.liveChallenge()
    const path = await t.submitClip(members[0], crew, challenge)
    const { rows } = await t.owner(
      `select p.completed_at = o.created_at as same
         from public.challenge_participants p, storage.objects o
        where p.challenge_id = $1 and p.user_id = $2 and o.name = $3`,
      [challenge, members[0], path],
    )
    assert.equal(rows[0].same, true)
  })

  it('counts a clip that finished uploading before the deadline but was saved during the grace window', async () => {
    const { members, crew, challenge } = await t.liveChallenge({ deadlineIn: '10 minutes' })
    const path = await t.upload(members[0], `${crew}/${challenge}/${members[0]}/${crypto.randomUUID()}.mov`)
    await t.advance(challenge, '12 minutes') // deadline was 2 min ago; the file landed 8 min before it

    await t.as(members[0], `select public.submit_video($1, $2, '')`, [challenge, path])
    assert.equal((await t.statuses(challenge))[members[0]], 'completed')
  })

  it('keeps COMPLETED (and the original time) when a clip is replaced', async () => {
    const { members, crew, challenge } = await t.liveChallenge()
    await t.submitClip(members[0], crew, challenge)
    const first = (await t.owner(`select completed_at from public.challenge_participants where challenge_id=$1 and user_id=$2`, [challenge, members[0]])).rows[0].completed_at
    await t.submitClip(members[0], crew, challenge, 'cleaner one')
    const row = (await t.owner(`select status::text, completed_at from public.challenge_participants where challenge_id=$1 and user_id=$2`, [challenge, members[0]])).rows[0]
    assert.equal(row.status, 'completed')
    assert.equal(row.completed_at.getTime(), first.getTime())
  })
})

describe('missed deadlines', () => {
  it('leaves everyone PENDING before the deadline, even if the job runs', async () => {
    const { members, challenge } = await t.liveChallenge()
    await t.runPuffJob()
    assert.equal((await t.statuses(challenge))[members[0]], 'pending')
  })

  it('does not finalize during the grace window right after the deadline', async () => {
    const { members, challenge } = await t.liveChallenge({ deadlineIn: '10 minutes' })
    await t.advance(challenge, '12 minutes') // 2 minutes past the deadline, inside the grace window
    await t.runPuffJob()
    assert.equal((await t.statuses(challenge))[members[0]], 'pending')
    const { rows } = await t.owner(`select finalized_at from public.challenges where id=$1`, [challenge])
    assert.equal(rows[0].finalized_at, null)
  })

  it('PUFFS members without a qualifying clip once deadline + grace passes', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    const [onTime, missed] = members
    await t.submitClip(onTime, crew, challenge)

    await t.advance(challenge, `1 day ${pastGrace}`)
    await t.runPuffJob()

    const s = await t.statuses(challenge)
    assert.equal(s[onTime], 'completed')
    assert.equal(s[missed], 'puffed')
    assert.equal(s[admin], 'completed')

    const puff = (await t.audit(challenge)).find((a) => a.user_id === missed)
    assert.equal(puff.source, 'deadline')
    assert.equal(puff.changed_by, null, 'decided by the system, not a person')

    const { rows } = await t.owner(`select finalized_at is not null as done from public.challenges where id=$1`, [challenge])
    assert.equal(rows[0].done, true)
  })

  it('shows the stored outcome through the status view members read', async () => {
    const { members, challenge } = await t.liveChallenge()
    await t.advance(challenge, `1 day ${pastGrace}`)
    await t.runPuffJob()
    const row = await t.one(
      members[1],
      `select effective_status, finalized_at is not null as final from public.challenge_participant_statuses where challenge_id=$1 and user_id=$2`,
      [challenge, members[0]],
    )
    assert.deepEqual(row, { effective_status: 'puffed', final: true })
  })
})

describe('late submissions', () => {
  it('refuses uploads after the deadline at the storage level', async () => {
    const { members, crew, challenge } = await t.liveChallenge({ deadlineIn: '10 minutes' })
    await t.advance(challenge, '11 minutes')
    await assert.rejects(
      t.upload(members[0], `${crew}/${challenge}/${members[0]}/${crypto.randomUUID()}.mov`),
      /row-level security/,
    )
  })

  it('refuses to record a file that finished uploading after the deadline', async () => {
    const { members, crew, challenge } = await t.liveChallenge({ deadlineIn: '10 minutes' })
    const path = await t.upload(members[0], `${crew}/${challenge}/${members[0]}/${crypto.randomUUID()}.mov`)
    await t.advance(challenge, '11 minutes')
    // Pretend Storage received the file after the deadline.
    await t.owner(`update storage.objects set created_at = now() where name = $1`, [path])

    const err = await t.errorOf(members[0], `select public.submit_video($1, $2, '')`, [challenge, path])
    assert.match(err, /finished after the deadline/)
    assert.equal((await t.statuses(challenge))[members[0]], 'pending')
  })

  it('does not let a late clip erase an existing Puff', async () => {
    const { members, crew, challenge } = await t.liveChallenge()
    // An upload that landed on time but was never recorded.
    const path = await t.upload(members[0], `${crew}/${challenge}/${members[0]}/${crypto.randomUUID()}.mov`)
    await t.advance(challenge, `1 day ${pastGrace}`)
    await t.runPuffJob()
    assert.equal((await t.statuses(challenge))[members[0]], 'puffed')
    const auditBefore = (await t.audit(challenge)).length

    const err = await t.errorOf(members[0], `select public.submit_video($1, $2, '')`, [challenge, path])
    assert.match(err, /Results for this challenge are final/)
    assert.equal((await t.statuses(challenge))[members[0]], 'puffed')
    assert.equal((await t.audit(challenge)).length, auditBefore, 'nothing changed')
  })
})

describe('canceled challenges', () => {
  it('marks pending members EXEMPT and never puffs anyone', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    await t.submitClip(members[0], crew, challenge)
    await t.as(admin, `select public.cancel_challenge($1)`, [challenge])

    let s = await t.statuses(challenge)
    assert.equal(s[members[0]], 'completed', 'makes still count')
    assert.equal(s[members[1]], 'exempt')

    await t.advance(challenge, `2 days`)
    await t.runPuffJob()
    s = await t.statuses(challenge)
    assert.ok(!Object.values(s).includes('puffed'))

    const cancel = (await t.audit(challenge)).find((a) => a.user_id === members[1])
    assert.equal(cancel.source, 'cancel')
  })

  it('refuses submissions and Puffs on a canceled challenge', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    const path = await t.upload(members[0], `${crew}/${challenge}/${members[0]}/${crypto.randomUUID()}.mov`)
    await t.as(admin, `select public.cancel_challenge($1)`, [challenge])
    assert.match(await t.errorOf(members[0], `select public.submit_video($1, $2, '')`, [challenge, path]), /isn't live/)
    assert.match(
      await t.errorOf(admin, `select public.admin_set_participant_status($1, $2, 'puffed', 'trying')`, [challenge, members[1]]),
      /Canceled challenges can't give Puffs/,
    )
  })

  it('cannot cancel after the deadline to wipe Puffs', async () => {
    const { admin, challenge } = await t.liveChallenge()
    await t.advance(challenge, `1 day ${pastGrace}`)
    await t.runPuffJob()
    assert.match(await t.errorOf(admin, `select public.cancel_challenge($1)`, [challenge]), /Results are final/)
  })
})

describe('deadline changes', () => {
  it('uses an extended deadline', async () => {
    const { admin, members, challenge } = await t.liveChallenge({ deadlineIn: '2 hours' })
    await t.as(admin, `select public.update_challenge($1, 'Kickflip the 5', '', starts_at, now() + interval '4 hours') from public.challenges where id = $1`, [challenge])

    await t.advance(challenge, '3 hours') // past the old deadline, before the new one
    await t.runPuffJob()
    assert.equal((await t.statuses(challenge))[members[0]], 'pending')

    await t.advance(challenge, `1 hour ${pastGrace}`)
    await t.runPuffJob()
    assert.equal((await t.statuses(challenge))[members[0]], 'puffed')
  })

  it('uses a shortened deadline', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge({ deadlineIn: '3 days' })
    await t.submitClip(members[0], crew, challenge)
    await t.as(admin, `select public.update_challenge($1, 'Kickflip the 5', '', starts_at, now() + interval '30 minutes') from public.challenges where id = $1`, [challenge])

    await t.advance(challenge, '36 minutes') // new deadline + grace has passed
    await t.runPuffJob()
    const s = await t.statuses(challenge)
    assert.equal(s[members[0]], 'completed', 'submitted before the new deadline')
    assert.equal(s[members[1]], 'puffed')
  })

  it('stops deadline edits once the deadline has passed', async () => {
    const { admin, challenge } = await t.liveChallenge({ deadlineIn: '10 minutes' })
    await t.advance(challenge, '11 minutes')
    const err = await t.errorOf(admin, `select public.update_challenge($1, 'x2', '', starts_at, now() + interval '1 day') from public.challenges where id = $1`, [challenge])
    assert.match(err, /is over/)
  })
})

describe('repeated and missed job runs', () => {
  it('is safe to run many times: same result, no duplicate audit rows', async () => {
    const { members, challenge } = await t.liveChallenge()
    await t.advance(challenge, `1 day ${pastGrace}`)

    const first = await t.runPuffJob()
    const afterFirst = { statuses: await t.statuses(challenge), audit: await t.audit(challenge) }
    const again = [await t.runPuffJob(), await t.runPuffJob(), await t.runPuffJob()]

    assert.ok(first >= 1)
    assert.deepEqual(again, [0, 0, 0], 'nothing left to finalize')
    assert.deepEqual(await t.statuses(challenge), afterFirst.statuses)
    assert.equal((await t.audit(challenge)).length, afterFirst.audit.length)
    assert.equal(afterFirst.statuses[members[0]], 'puffed')
  })

  it('catches up on challenges whose scheduled run was missed', async () => {
    const a = await t.liveChallenge()
    const b = await t.liveChallenge()
    await t.advance(a.challenge, '3 days') // overdue for two days: several runs "missed"
    await t.advance(b.challenge, `1 day ${pastGrace}`)

    await t.runPuffJob()
    assert.equal((await t.statuses(a.challenge))[a.members[0]], 'puffed')
    assert.equal((await t.statuses(b.challenge))[b.members[0]], 'puffed')
  })

  it('records a heartbeat on every run', async () => {
    await t.runPuffJob('cron')
    const before = (await t.owner(`select total_runs from private.puff_job_heartbeat`)).rows[0].total_runs
    await t.runPuffJob('cron')
    const { rows } = await t.owner(`select total_runs, last_source, now() - last_run_at < interval '1 minute' as recent from private.puff_job_heartbeat`)
    assert.equal(Number(rows[0].total_runs), Number(before) + 1)
    assert.equal(rows[0].last_source, 'cron')
    assert.equal(rows[0].recent, true)
  })

  it('lets a crew member’s app finalize an overdue challenge as a fallback, once', async () => {
    const { members, challenge } = await t.liveChallenge()
    await t.advance(challenge, `1 day ${pastGrace}`)
    assert.equal((await t.one(members[1], `select public.finalize_challenge_if_due($1) as done`, [challenge])).done, true)
    assert.equal((await t.one(members[1], `select public.finalize_challenge_if_due($1) as done`, [challenge])).done, false)
    assert.equal((await t.statuses(challenge))[members[0]], 'puffed')
  })

  it('does not let the fallback finalize early', async () => {
    const { members, challenge } = await t.liveChallenge()
    assert.equal((await t.one(members[0], `select public.finalize_challenge_if_due($1) as done`, [challenge])).done, false)
    assert.equal((await t.statuses(challenge))[members[0]], 'pending')
  })
})

describe('admin corrections', () => {
  it('lets an admin overturn a Puff, with an audit record', async () => {
    const { admin, members, challenge } = await t.liveChallenge()
    await t.advance(challenge, `1 day ${pastGrace}`)
    await t.runPuffJob()

    await t.as(admin, `select public.admin_set_participant_status($1, $2, 'completed', 'Clip was sent in the group chat on time')`, [
      challenge,
      members[0],
    ])
    assert.equal((await t.statuses(challenge))[members[0]], 'completed')

    const fix = (await t.audit(challenge)).filter((a) => a.user_id === members[0]).at(-1)
    assert.deepEqual(
      { from: fix.old_status, to: fix.new_status, source: fix.source, by: fix.changed_by, reason: fix.reason },
      { from: 'puffed', to: 'completed', source: 'admin', by: admin, reason: 'Clip was sent in the group chat on time' },
    )

    await t.runPuffJob()
    assert.equal((await t.statuses(challenge))[members[0]], 'completed', 'the job never undoes a correction')
  })

  it('protects hand-set statuses from automatic changes', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    await t.as(admin, `select public.admin_set_participant_status($1, $2, 'exempt', 'Injured this week')`, [challenge, members[0]])
    await t.submitClip(members[0], crew, challenge)
    assert.equal((await t.statuses(challenge))[members[0]], 'exempt', 'a submission does not override it')
    await t.advance(challenge, `1 day ${pastGrace}`)
    await t.runPuffJob()
    assert.equal((await t.statuses(challenge))[members[0]], 'exempt', 'the deadline job does not override it')
  })

  it('can hand a member back to the automatic rules before the deadline', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    await t.submitClip(members[0], crew, challenge)
    await t.as(admin, `select public.admin_set_participant_status($1, $2, 'puffed', 'Board touched the rail')`, [challenge, members[0]])
    assert.equal((await t.statuses(challenge))[members[0]], 'puffed')
    await t.as(admin, `select public.admin_set_participant_status($1, $2, 'pending', 'Rewatched, it was clean')`, [challenge, members[0]])
    assert.equal((await t.statuses(challenge))[members[0]], 'completed', 'on-time clip on file → completed again')

    await t.advance(challenge, `1 day ${pastGrace}`)
    await t.runPuffJob()
    assert.match(
      await t.errorOf(admin, `select public.admin_set_participant_status($1, $2, 'pending', 'undo')`, [challenge, members[0]]),
      /Results are final/,
    )
  })

  it('requires a reason, an admin, and someone other than yourself', async () => {
    const { admin, members, challenge } = await t.liveChallenge()
    const call = `select public.admin_set_participant_status($1, $2, 'completed', $3)`
    assert.match(await t.errorOf(admin, call, [challenge, members[0], '  ']), /Add a short reason/)
    assert.match(await t.errorOf(members[1], call, [challenge, members[0], 'my mate']), /Only crew admins/)
    assert.match(await t.errorOf(admin, call, [challenge, admin, 'me']), /can't change your own status/)
  })
})

describe('security', () => {
  it('only the system can run the deadline job', async () => {
    const { members } = await t.liveChallenge()
    assert.match(await t.errorOf(members[0], `select private.finalize_due_challenges('cron')`), /permission denied/)
    assert.match(await t.errorOf(null, `select private.finalize_due_challenges('cron')`), /permission denied/)
  })

  it('members cannot write statuses or audit rows directly', async () => {
    const { members, challenge } = await t.liveChallenge()
    assert.match(
      await t.errorOf(members[0], `update public.challenge_participants set status = 'completed' where challenge_id = $1`, [challenge]),
      /permission denied/,
    )
    assert.match(
      await t.errorOf(members[0], `insert into public.participant_status_audit (challenge_id, user_id, new_status, source) values ($1, $2, 'completed', 'admin')`, [challenge, members[0]]),
      /permission denied/,
    )
  })

  it('keeps status history inside the crew', async () => {
    const { members, crew, challenge } = await t.liveChallenge()
    await t.submitClip(members[0], crew, challenge)
    const outsider = await t.signUp(`outsider_${Math.random().toString(36).slice(2, 7)}`)
    assert.equal((await t.as(members[1], `select * from public.participant_status_audit where challenge_id=$1`, [challenge])).rows.length >= 1, true)
    assert.equal((await t.as(outsider, `select * from public.participant_status_audit where challenge_id=$1`, [challenge])).rows.length, 0)
    assert.match(await t.errorOf(outsider, `select public.finalize_challenge_if_due($1)`, [challenge]), /doesn't exist/)
  })

  it('audits even hand edits made outside the app', async () => {
    const { members, challenge } = await t.liveChallenge()
    await t.owner(`update public.challenge_participants set status = 'exempt' where challenge_id=$1 and user_id=$2`, [challenge, members[0]])
    const entry = (await t.audit(challenge)).find((a) => a.user_id === members[0])
    assert.equal(entry.source, 'manual')
  })

  it('reports scheduler health without pretending a scheduler exists', async () => {
    const status = (await t.one(null, `select public.puff_system_status() as s`)).s
    assert.equal(status.scheduler_installed, false, 'PGlite has no pg_cron, so it must say so')
    assert.equal(typeof status.overdue_challenges, 'number')
  })
})

describe('time zones and daylight saving time', () => {
  it('stores deadlines as exact instants regardless of the session time zone', async () => {
    await t.owner(`set timezone = 'America/New_York'`)
    try {
      // DST ends 2026-11-01 at 2:00 AM in New York (EDT −4 → EST −5).
      const { rows } = await t.owner(`
        select
          ('2026-10-31 23:59'::timestamptz at time zone 'UTC')::text as before_switch,
          ('2026-11-01 23:59'::timestamptz at time zone 'UTC')::text as after_switch,
          ('2026-11-01T23:59:00-05:00'::timestamptz = '2026-11-02T04:59:00Z'::timestamptz) as same_instant`)
      assert.deepEqual(rows[0], {
        before_switch: '2026-11-01 03:59:00',
        after_switch: '2026-11-02 04:59:00',
        same_instant: true,
      })
    } finally {
      await t.owner(`set timezone = 'UTC'`)
    }
  })

  it('finalizes on the instant, across a DST change', async () => {
    const { members, challenge } = await t.liveChallenge()
    // A deadline on the night the clocks change: 11:59 PM Sunday Nov 1 (EST) in New York.
    await t.owner(`update public.challenges set starts_at = '2026-10-26T00:00:00-04:00', deadline = '2026-11-01T23:59:00-05:00' where id = $1`, [challenge])
    const { rows } = await t.owner(`select deadline = '2026-11-02T04:59:00Z'::timestamptz as ok from public.challenges where id=$1`, [challenge])
    assert.equal(rows[0].ok, true)
    await t.runPuffJob() // "now" is after that date, so it's overdue
    assert.equal((await t.statuses(challenge))[members[0]], 'puffed')
  })
})

