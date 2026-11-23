// Crew stats (totals, streaks, completion %) and emoji reactions, including
// who is allowed to see and change them. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createTestDb } from './harness.mjs'

let t
before(async () => {
  t = await createTestDb()
})
after(() => t.close())

/** A crew with an admin and `count` members. */
async function crewOf(count) {
  const tag = Math.random().toString(36).slice(2, 8)
  const admin = await t.signUp(`sa_${tag}`)
  const members = []
  for (let i = 0; i < count; i++) members.push(await t.signUp(`s${i}_${tag}`))
  const crew = (await t.one(admin, `select public.create_crew('Stats ${tag}') as id`)).id
  const code = (await t.one(admin, `select invite_code from public.crews where id = $1`, [crew])).invite_code
  for (const m of members) await t.as(m, `select public.join_crew($1)`, [code])
  return { admin, members, crew, code }
}

/** Publishes a challenge in `crew` with the trick video attached. Returns its id. */
async function publish(admin, crew, title = 'Trick') {
  const id = (
    await t.one(admin, `select public.create_challenge($1, $2, '', now() - interval '1 hour', now() + interval '1 day') as id`, [crew, title])
  ).id
  const demo = await t.upload(admin, `${crew}/${id}/demo/${crypto.randomUUID()}.mov`)
  await t.as(admin, `select public.set_challenge_demo($1, $2)`, [id, demo])
  await t.as(admin, `select public.publish_challenge($1)`, [id])
  return id
}

let weeksAgo = 200
/**
 * One finished week: `landed` upload on time, everyone else gets puffed by the
 * deadline job. `canceled` cancels it instead. Each call is a week later than the last.
 */
async function week({ admin, crew }, landed = [], { canceled = false } = {}) {
  const id = await publish(admin, crew)
  for (const uid of landed) await t.submitClip(uid, crew, id)
  if (canceled) await t.as(admin, `select public.cancel_challenge($1)`, [id])
  weeksAgo -= 7
  await t.advance(id, `${weeksAgo} days`)
  await t.runPuffJob()
  return id
}

async function stats(viewer, crew) {
  const { rows } = await t.as(viewer, `select * from public.crew_member_stats($1)`, [crew])
  return Object.fromEntries(rows.map((r) => [r.user_id, r]))
}

const pick = (s) => ({
  completed: s.completed,
  puffs: s.puffs,
  exempt: s.exempt,
  pct: s.completion_pct,
  current: s.current_streak,
  longest: s.longest_streak,
})

describe('crew stats', () => {
  it('counts totals, streaks and completion % from finished challenges', async () => {
    const c = await crewOf(2)
    const [a, b] = c.members
    // Oldest → newest for a: ✓ ✓ ✗ ✓ ✓ ✓ (canceled) ✓
    await week(c, [a, b])
    await week(c, [a])
    await week(c, [b])
    await week(c, [a])
    await week(c, [a])
    await week(c, [a, b])
    await week(c, [], { canceled: true })
    await week(c, [a])

    const s = await stats(b, c.crew)
    assert.deepEqual(pick(s[a]), { completed: 6, puffs: 1, exempt: 1, pct: 86, current: 4, longest: 4 })
    // b: ✓ ✗ ✓ ✗ ✗ ✓ (canceled) ✗
    assert.deepEqual(pick(s[b]), { completed: 3, puffs: 4, exempt: 1, pct: 43, current: 0, longest: 1 })
    assert.equal(s[c.admin].completed, 7, 'the trick-video uploader is completed every week')
  })

  it('a canceled week neither breaks nor extends a streak', async () => {
    const c = await crewOf(1)
    const [a] = c.members
    await week(c, [a])
    await week(c, [], { canceled: true })
    await week(c, [a])
    assert.deepEqual(pick((await stats(a, c.crew))[a]), { completed: 2, puffs: 0, exempt: 1, pct: 100, current: 2, longest: 2 })
  })

  it('reflects admin corrections: a Puff turned into a make, a make excused', async () => {
    const c = await crewOf(1)
    const [a] = c.members
    await week(c, [a])
    const missed = await week(c, [])
    const made = await week(c, [a])
    let s = (await stats(a, c.crew))[a]
    assert.deepEqual(pick(s), { completed: 2, puffs: 1, exempt: 0, pct: 67, current: 1, longest: 1 })

    await t.as(c.admin, `select public.admin_set_participant_status($1, $2, 'completed', 'Clip was sent in the group chat')`, [missed, a])
    s = (await stats(a, c.crew))[a]
    assert.deepEqual(pick(s), { completed: 3, puffs: 0, exempt: 0, pct: 100, current: 3, longest: 3 })

    await t.as(c.admin, `select public.admin_set_participant_status($1, $2, 'exempt', 'Injured that week')`, [made, a])
    s = (await stats(a, c.crew))[a]
    assert.deepEqual(pick(s), { completed: 2, puffs: 0, exempt: 1, pct: 100, current: 2, longest: 2 })

    await t.as(c.admin, `select public.admin_set_participant_status($1, $2, 'puffed', 'Clip was a fake')`, [missed, a])
    s = (await stats(a, c.crew))[a]
    assert.deepEqual(pick(s), { completed: 1, puffs: 1, exempt: 1, pct: 50, current: 0, longest: 1 })
  })

  it('an open challenge: a clip counts right away, no clip yet counts for nothing', async () => {
    const c = await crewOf(2)
    const [a, b] = c.members
    await week(c, [a, b])
    const open = await publish(c.admin, c.crew)
    await t.submitClip(a, c.crew, open)
    const s = await stats(a, c.crew)
    assert.deepEqual(pick(s[a]), { completed: 2, puffs: 0, exempt: 0, pct: 100, current: 2, longest: 2 })
    assert.deepEqual(pick(s[b]), { completed: 1, puffs: 0, exempt: 0, pct: 100, current: 1, longest: 1 })
  })

  it('someone who joined late is only judged on challenges since they joined', async () => {
    const c = await crewOf(1)
    await week(c, [])
    await week(c, [])
    const late = await t.signUp(`late_${Math.random().toString(36).slice(2, 8)}`)
    await t.as(late, `select public.join_crew($1)`, [c.code])
    let s = (await stats(late, c.crew))[late]
    assert.deepEqual(pick(s), { completed: 0, puffs: 0, exempt: 0, pct: null, current: 0, longest: 0 })
    await week(c, [late])
    s = (await stats(late, c.crew))[late]
    assert.deepEqual(pick(s), { completed: 1, puffs: 0, exempt: 0, pct: 100, current: 1, longest: 1 })
  })

  it('lists current members only, with their role', async () => {
    const c = await crewOf(2)
    await week(c, [c.members[0]])
    await t.as(c.members[1], `select public.leave_crew($1)`, [c.crew])
    const s = await stats(c.admin, c.crew)
    assert.deepEqual(Object.keys(s).sort(), [c.admin, c.members[0]].sort())
    assert.equal(s[c.admin].role, 'admin')
  })

  it('refuses people outside the crew, former members and signed-out users', async () => {
    const c = await crewOf(2)
    const outsider = await t.signUp(`out_${Math.random().toString(36).slice(2, 8)}`)
    assert.match(await t.errorOf(outsider, `select * from public.crew_member_stats($1)`, [c.crew]), /not a member/)

    await t.as(c.members[1], `select public.leave_crew($1)`, [c.crew])
    assert.match(await t.errorOf(c.members[1], `select * from public.crew_member_stats($1)`, [c.crew]), /not a member/)

    assert.match(await t.errorOf(null, `select * from public.crew_member_stats($1)`, [c.crew]), /permission denied/)
  })

  it('member history is private to the crew', async () => {
    const c = await crewOf(1)
    await week(c, [c.members[0]])
    const outsider = await t.signUp(`peek_${Math.random().toString(36).slice(2, 8)}`)
    const { rows } = await t.as(outsider, `select * from public.challenge_participant_statuses where crew_id = $1`, [c.crew])
    assert.equal(rows.length, 0)
    const subs = await t.as(outsider, `select * from public.challenge_submissions where user_id = $1`, [c.members[0]])
    assert.equal(subs.rows.length, 0)
  })
})

describe('reactions', () => {
  async function clipSetup() {
    const c = await crewOf(2)
    const challenge = await publish(c.admin, c.crew)
    await t.submitClip(c.members[0], c.crew, challenge)
    const sub = (await t.owner(`select id from public.challenge_submissions where challenge_id = $1`, [challenge])).rows[0].id
    return { ...c, challenge, sub }
  }
  const toggle = (uid, sub, emoji) => t.one(uid, `select public.toggle_reaction($1, $2) as added`, [sub, emoji]).then((r) => r.added)
  const reactions = (uid, sub) =>
    t.as(uid, `select user_id, emoji from public.submission_reactions where submission_id = $1 order by emoji`, [sub]).then((r) => r.rows)

  it('toggles a reaction on and off, one of each emoji per person', async () => {
    const { members, admin, sub } = await clipSetup()
    assert.equal(await toggle(members[1], sub, '🔥'), true)
    assert.equal(await toggle(admin, sub, '🔥'), true)
    assert.equal(await toggle(members[1], sub, '🤯'), true)
    assert.equal((await reactions(members[0], sub)).length, 3)

    assert.equal(await toggle(members[1], sub, '🔥'), false)
    const left = await reactions(members[0], sub)
    assert.deepEqual(left.map((r) => r.emoji).sort(), ['🔥', '🤯'].sort())
  })

  it('rejects emoji outside the set', async () => {
    const { members, sub } = await clipSetup()
    assert.match(await t.errorOf(members[1], `select public.toggle_reaction($1, 'lol')`, [sub]), /Unknown reaction/)
  })

  it('keeps reactions inside the crew', async () => {
    const { members, sub } = await clipSetup()
    await toggle(members[1], sub, '🤙')
    const outsider = await t.signUp(`r_out_${Math.random().toString(36).slice(2, 8)}`)
    assert.match(await t.errorOf(outsider, `select public.toggle_reaction($1, '🔥')`, [sub]), /Clip not found/)
    assert.equal((await reactions(outsider, sub)).length, 0, 'outsiders can’t read them')
    assert.match(await t.errorOf(null, `select public.toggle_reaction($1, '🔥')`, [sub]), /permission denied/)
  })

  it('former members can no longer react or see reactions', async () => {
    const { crew, members, sub } = await clipSetup()
    await toggle(members[1], sub, '🔥')
    await t.as(members[1], `select public.leave_crew($1)`, [crew])
    assert.match(await t.errorOf(members[1], `select public.toggle_reaction($1, '🤯')`, [sub]), /Clip not found/)
    assert.equal((await reactions(members[1], sub)).length, 0)
  })

  it('can’t be written directly, only through toggle_reaction', async () => {
    const { members, sub } = await clipSetup()
    assert.match(
      await t.errorOf(members[1], `insert into public.submission_reactions (submission_id, user_id, emoji) values ($1, $2, '🔥')`, [sub, members[1]]),
      /permission denied/,
    )
    await toggle(members[1], sub, '🔥')
    await t.as(members[0], `delete from public.submission_reactions where submission_id = $1`, [sub]).catch(() => {})
    assert.equal((await reactions(members[1], sub)).length, 1, 'the clip owner can’t delete other people’s reactions')
  })

  it('clears reactions when the clip is replaced with a new video', async () => {
    const { crew, challenge, members, sub } = await clipSetup()
    await toggle(members[1], sub, '🔥')
    await t.submitClip(members[0], crew, challenge, 'cleaner one')
    const same = (await t.owner(`select id from public.challenge_submissions where challenge_id = $1`, [challenge])).rows[0].id
    assert.equal(same, sub)
    assert.equal((await reactions(members[1], sub)).length, 0)
  })
})
