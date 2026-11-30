// People who join the crew while a challenge is open take part in it.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createTestDb } from './harness.mjs'

let t
before(async () => {
  t = await createTestDb()
})
after(() => t.close())

const tag = () => Math.random().toString(36).slice(2, 8)
const codeOf = async (uid, crew) =>
  (await t.one(uid, `select invite_code from public.crews where id = $1`, [crew])).invite_code
async function joiner(crew, admin) {
  const uid = await t.signUp(`lj_${tag()}`)
  await t.as(uid, `select public.join_crew($1)`, [await codeOf(admin, crew)])
  return uid
}
const participant = async (challenge, uid) =>
  (await t.owner(`select status::text, joined_late from public.challenge_participants where challenge_id = $1 and user_id = $2`, [challenge, uid])).rows[0]

describe('joining mid-challenge', () => {
  it('adds someone who joins a live challenge, marked as joined late', async () => {
    const { admin, crew, challenge } = await t.liveChallenge()
    const late = await joiner(crew, admin)
    assert.deepEqual(await participant(challenge, late), { status: 'pending', joined_late: true })
    const seen = await t.as(late, `select joined_late from public.challenge_participant_statuses where challenge_id = $1 and user_id = $2`, [challenge, late])
    assert.equal(seen.rows[0].joined_late, true)
  })

  it('lets them upload a clip and complete it', async () => {
    const { admin, crew, challenge } = await t.liveChallenge()
    const late = await joiner(crew, admin)
    await t.submitClip(late, crew, challenge)
    assert.equal((await participant(challenge, late)).status, 'completed')
  })

  it('excuses them instead of puffing them if they miss the deadline; on-time members are still puffed', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    const late = await joiner(crew, admin)
    await t.advance(challenge, '2 days')
    await t.runPuffJob()
    const s = await t.statuses(challenge)
    assert.equal(s[late], 'exempt')
    assert.equal(s[members[0]], 'puffed')
    const entry = (await t.audit(challenge)).find((a) => a.user_id === late && a.new_status === 'exempt')
    assert.match(entry.reason, /Joined after the challenge started/)
  })

  it('treats someone who joins before the challenge starts as a normal participant', async () => {
    const admin = await t.signUp(`lj_admin_${tag()}`)
    const crew = (await t.one(admin, `select public.create_crew('Early ${tag()}') as id`)).id
    const challenge = (
      await t.one(admin, `select public.create_challenge($1, 'Next week', '', now() + interval '1 day', now() + interval '3 days') as id`, [crew])
    ).id
    const demo = await t.upload(admin, `${crew}/${challenge}/demo/${crypto.randomUUID()}.mov`)
    await t.as(admin, `select public.set_challenge_demo($1, $2)`, [challenge, demo])
    await t.as(admin, `select public.publish_challenge($1)`, [challenge])

    const early = await joiner(crew, admin)
    assert.deepEqual(await participant(challenge, early), { status: 'pending', joined_late: false })
    await t.advance(challenge, '4 days')
    await t.runPuffJob()
    assert.equal((await t.statuses(challenge))[early], 'puffed')
  })

  it('does not add anyone to finished or canceled challenges', async () => {
    const { admin, crew, challenge } = await t.liveChallenge()
    await t.as(admin, `select public.cancel_challenge($1)`, [challenge])
    const late = await joiner(crew, admin)
    assert.equal(await participant(challenge, late), undefined)
  })

  it('leaving and rejoining keeps the original entry (no duplicates, no reset)', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    await t.submitClip(members[0], crew, challenge)
    await t.as(members[0], `select public.leave_crew($1)`, [crew])
    await t.as(members[0], `select public.join_crew($1)`, [await codeOf(admin, crew)])
    assert.deepEqual(await participant(challenge, members[0]), { status: 'completed', joined_late: false })
  })
})

describe('catching up existing members', () => {
  it('adds members who joined before this update to the open challenge, as late', async () => {
    const { admin, crew, challenge } = await t.liveChallenge()
    // Simulate the old behavior: someone joined but wasn't added.
    const missed = await joiner(crew, admin)
    await t.owner(`delete from public.challenge_participants where challenge_id = $1 and user_id = $2`, [challenge, missed])

    await t.owner(`do $$ declare m record; begin
      for m in select crew_id, user_id from public.crew_members loop
        perform private.add_to_open_challenges(m.crew_id, m.user_id);
      end loop; end $$`)
    assert.deepEqual(await participant(challenge, missed), { status: 'pending', joined_late: true })
  })
})
