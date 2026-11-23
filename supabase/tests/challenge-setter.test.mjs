// Anyone in the crew can set the week's challenge; the first to publish wins.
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

/** A crew with an admin and members a, b, c (all regular members). */
async function crew() {
  const admin = await t.signUp(`cs_admin_${tag()}`)
  const [a, b, c] = [await t.signUp(`cs_a_${tag()}`), await t.signUp(`cs_b_${tag()}`), await t.signUp(`cs_c_${tag()}`)]
  const id = (await t.one(admin, `select public.create_crew('Setters ${tag()}') as id`)).id
  const code = (await t.one(admin, `select invite_code from public.crews where id = $1`, [id])).invite_code
  for (const m of [a, b, c]) await t.as(m, `select public.join_crew($1)`, [code])
  await t.as(a, `update public.profiles set display_name = 'Ana' where id = $1`, [a])
  return { admin, a, b, c, crew: id }
}

/** `uid` drafts a challenge and attaches their trick video. Returns its id. */
async function draft(uid, crewId, title = 'Tre flip the 3') {
  const id = (
    await t.one(uid, `select public.create_challenge($1, $2, '', now() - interval '1 hour', now() + interval '2 days') as id`, [crewId, title])
  ).id
  const demo = await t.upload(uid, `${crewId}/${id}/demo/${crypto.randomUUID()}.mov`)
  await t.as(uid, `select public.set_challenge_demo($1, $2)`, [id, demo])
  return id
}
const publish = (uid, id) => t.as(uid, `select public.publish_challenge($1)`, [id])
const sees = (uid, id) => t.as(uid, `select 1 from public.challenges where id = $1`, [id]).then((r) => r.rows.length === 1)

describe('anyone can set the challenge', () => {
  it('a regular member drafts, uploads the trick video, publishes, and is completed', async () => {
    const { admin, a, b, crew: crewId } = await crew()
    const id = await draft(a, crewId)
    await publish(a, id)
    const s = await t.statuses(id)
    assert.equal(s[a], 'completed', 'the setter landed it on video')
    assert.equal(s[b], 'pending')
    assert.equal(s[admin], 'pending', 'admins are just participants in someone else’s challenge')
    const row = (await t.owner(`select created_by, demo_uploaded_by from public.challenges where id = $1`, [id])).rows[0]
    assert.deepEqual([row.created_by, row.demo_uploaded_by], [a, a])
  })

  it('first to publish wins; the next person is told who set it', async () => {
    const { a, b, crew: crewId } = await crew()
    const first = await draft(a, crewId, 'Kickflip')
    const second = await draft(b, crewId, 'Heelflip')
    await publish(a, first)
    assert.match(await t.errorOf(b, `select public.publish_challenge($1)`, [second]), /Ana already set this week's challenge/)
    assert.equal((await t.owner(`select status::text from public.challenges where id = $1`, [second])).rows[0].status, 'draft')
  })

  it('after the deadline, someone else (or the same person) can set the next one', async () => {
    const { a, b, crew: crewId } = await crew()
    const week1 = await draft(a, crewId)
    await publish(a, week1)
    await t.advance(week1, '10 days') // a week before week 2
    await t.runPuffJob()

    const week2 = await draft(b, crewId, 'Week 2')
    await publish(b, week2)
    await t.advance(week2, '3 days')
    await t.runPuffJob()

    const week3 = await draft(b, crewId, 'Week 3')
    await publish(b, week3)
    assert.equal((await t.statuses(week3))[b], 'completed')
  })

  it('a canceled challenge frees the week for someone else', async () => {
    const { a, b, crew: crewId } = await crew()
    const first = await draft(a, crewId)
    await publish(a, first)
    await t.as(a, `select public.cancel_challenge($1)`, [first])
    const second = await draft(b, crewId)
    await publish(b, second)
  })

  it('drafts are visible only to the person writing them', async () => {
    const { admin, a, b, crew: crewId } = await crew()
    const id = await draft(a, crewId)
    assert.equal(await sees(a, id), true)
    assert.equal(await sees(b, id), false)
    assert.equal(await sees(admin, id), false)
    await publish(a, id)
    assert.equal(await sees(b, id), true)
  })
})

describe('only the setter runs their challenge', () => {
  it('other members (and admins) can’t edit, publish, or change the trick video', async () => {
    const { admin, a, b, crew: crewId } = await crew()
    const id = await draft(a, crewId)
    for (const other of [b, admin]) {
      assert.match(await t.errorOf(other, `select public.publish_challenge($1)`, [id]), /Only the person who set/)
      assert.match(
        await t.errorOf(other, `select public.update_challenge($1, 'Mine now', '', now(), now() + interval '1 day')`, [id]),
        /Only the person who set/,
      )
      const theirs = `${crewId}/${id}/demo/${crypto.randomUUID()}.mov`
      assert.match(
        await t.errorOf(other, `insert into storage.objects (bucket_id, name) values ('challenge-videos', $1)`, [theirs]),
        /row-level security/,
      )
    }
    await publish(a, id)
    assert.match(
      await t.errorOf(b, `select public.update_challenge($1, 'Mine now', '', starts_at, deadline) from public.challenges where id = $1`, [id]),
      /Only the person who set/,
    )
  })

  it('the setter can edit their live challenge', async () => {
    const { a, crew: crewId } = await crew()
    const id = await draft(a, crewId)
    await publish(a, id)
    await t.as(a, `select public.update_challenge($1, 'Tre flip the 4', '', starts_at, deadline + interval '1 day') from public.challenges where id = $1`, [id])
    assert.equal((await t.owner(`select title from public.challenges where id = $1`, [id])).rows[0].title, 'Tre flip the 4')
  })

  it('a regular member can’t cancel someone else’s challenge; an admin can', async () => {
    const { admin, a, b, crew: crewId } = await crew()
    const id = await draft(a, crewId)
    await publish(a, id)
    assert.match(await t.errorOf(b, `select public.cancel_challenge($1)`, [id]), /Only the person who set this challenge or a crew admin/)
    await t.as(admin, `select public.cancel_challenge($1)`, [id])
    assert.equal((await t.statuses(id))[b], 'exempt')
  })

  it('an admin can’t discard someone else’s draft', async () => {
    const { admin, a, crew: crewId } = await crew()
    const id = await draft(a, crewId)
    assert.match(await t.errorOf(admin, `select public.cancel_challenge($1)`, [id]), /Only the person who set/)
  })

  it('a setter who left the crew can no longer change it', async () => {
    const { a, crew: crewId } = await crew()
    const id = await draft(a, crewId)
    await publish(a, id)
    await t.as(a, `select public.leave_crew($1)`, [crewId])
    assert.match(
      await t.errorOf(a, `select public.update_challenge($1, 'x', '', now(), now() + interval '1 day')`, [id]),
      /Only the person who set/,
    )
  })

  it('people outside the crew can’t start a challenge in it', async () => {
    const { crew: crewId } = await crew()
    const outsider = await t.signUp(`cs_out_${tag()}`)
    assert.match(
      await t.errorOf(outsider, `select public.create_challenge($1, 'Sneaky', '', now(), now() + interval '1 day')`, [crewId]),
      /not in this crew/,
    )
  })
})
