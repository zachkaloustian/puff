// Emoji reactions on the trick video. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createTestDb } from './harness.mjs'

let t
before(async () => {
  t = await createTestDb()
})
after(() => t.close())

const toggle = (uid, challenge, emoji) =>
  t.one(uid, `select public.toggle_demo_reaction($1, $2) as added`, [challenge, emoji]).then((r) => r.added)
const reactions = (uid, challenge) =>
  t.as(uid, `select user_id, emoji from public.demo_reactions where challenge_id = $1`, [challenge]).then((r) => r.rows)

describe('trick-video reactions', () => {
  it('any crew member can toggle reactions on, and off again', async () => {
    const { admin, members, challenge } = await t.liveChallenge()
    assert.equal(await toggle(members[0], challenge, '🔥'), true)
    assert.equal(await toggle(members[1], challenge, '🔥'), true)
    assert.equal(await toggle(admin, challenge, '🤯'), true)
    assert.equal((await reactions(members[1], challenge)).length, 3)
    assert.equal(await toggle(members[0], challenge, '🔥'), false)
    assert.equal((await reactions(members[1], challenge)).length, 2)
  })

  it('works on a finished challenge too', async () => {
    const { members, challenge } = await t.liveChallenge()
    await t.advance(challenge, '3 days')
    await t.runPuffJob()
    assert.equal(await toggle(members[0], challenge, '👏'), true)
  })

  it('stays inside the crew', async () => {
    const { members, challenge, crew } = await t.liveChallenge()
    await toggle(members[0], challenge, '🔥')
    const outsider = await t.signUp(`dr_out_${Math.random().toString(36).slice(2, 8)}`)
    assert.match(await t.errorOf(outsider, `select public.toggle_demo_reaction($1, '🔥')`, [challenge]), /Video not found/)
    assert.equal((await reactions(outsider, challenge)).length, 0)
    await t.as(members[1], `select public.leave_crew($1)`, [crew])
    assert.equal((await reactions(members[1], challenge)).length, 0, 'gone once you leave')
    assert.match(await t.errorOf(null, `select public.toggle_demo_reaction($1, '🔥')`, [challenge]), /permission denied/)
  })

  it('can’t react to a draft, use an unknown emoji, or write the table directly', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    assert.match(await t.errorOf(members[0], `select public.toggle_demo_reaction($1, 'lol')`, [challenge]), /Unknown reaction/)
    assert.match(
      await t.errorOf(members[0], `insert into public.demo_reactions (challenge_id, user_id, emoji) values ($1, $2, '🔥')`, [challenge, members[0]]),
      /permission denied/,
    )
    await t.advance(challenge, '3 days')
    await t.runPuffJob()
    const draft = (await t.one(admin, `select public.create_challenge($1, 'Next one', '', now(), now() + interval '1 day') as id`, [crew])).id
    const demo = await t.upload(admin, `${crew}/${draft}/demo/${crypto.randomUUID()}.mov`)
    await t.as(admin, `select public.set_challenge_demo($1, $2)`, [draft, demo])
    assert.match(await t.errorOf(admin, `select public.toggle_demo_reaction($1, '🔥')`, [draft]), /Video not found/)
  })

  it('clears reactions when the setter replaces the trick video', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge()
    await toggle(members[0], challenge, '🔥')
    const replacement = await t.upload(admin, `${crew}/${challenge}/demo/${crypto.randomUUID()}.mov`)
    await t.as(admin, `select public.set_challenge_demo($1, $2)`, [challenge, replacement])
    assert.equal((await reactions(members[0], challenge)).length, 0)
  })
})
