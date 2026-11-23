// Upgrading a database that already has data from before the automatic puff
// system (statuses were partly computed on the fly then). The new migrations
// must bring it in line: on-time clips count, canceled challenges are exempt,
// and overdue challenges get finalized — all audited.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createTestDb } from './harness.mjs'

const PUFF_SYSTEM = '20261123' // first migration of the automatic puff system

let t
let ids
before(async () => {
  t = await createTestDb({ before: PUFF_SYSTEM })

  const A = await t.signUp('old_admin')
  const B = await t.signUp('old_member_b')
  const C = await t.signUp('old_member_c')
  const crew = (await t.one(A, `select public.create_crew('Old Crew') as id`)).id
  const code = (await t.one(A, `select invite_code from public.crews where id = $1`, [crew])).invite_code
  await t.as(B, `select public.join_crew($1)`, [code])
  await t.as(C, `select public.join_crew($1)`, [code])

  const publish = async (title) => {
    const id = (await t.one(A, `select public.create_challenge($1, $2, '', now() - interval '1 hour', now() + interval '1 day') as id`, [crew, title])).id
    const demo = await t.upload(A, `${crew}/${id}/demo/${crypto.randomUUID()}.mov`)
    await t.as(A, `select public.set_challenge_demo($1, $2)`, [id, demo])
    await t.as(A, `select public.publish_challenge($1)`, [id])
    return id
  }

  // Last week: B uploaded on time but nobody marked it; C did nothing. Then the deadline passed.
  const past = await publish('Last week')
  const clip = await t.upload(B, `${crew}/${past}/${B}/${crypto.randomUUID()}.mov`)
  await t.as(B, `select public.submit_video($1, $2, '')`, [past, clip])
  await t.advance(past, '3 days')

  // Rained out: canceled under the old rules (statuses stayed 'pending').
  const rained = await publish('Rained out')
  await t.as(A, `select public.cancel_challenge($1)`, [rained])

  // This week: still open; B already uploaded.
  const open = await publish('This week')
  await t.upload(B, `${crew}/${open}/${B}/${crypto.randomUUID()}.mov`).then((p) =>
    t.as(B, `select public.submit_video($1, $2, '')`, [open, p]),
  )

  ids = { A, B, C, past, rained, open }
  await t.applyRemainingMigrations()
})
after(() => t.close())

describe('upgrading existing data', () => {
  it('finalizes last week: the on-time clip counts, the no-show is puffed', async () => {
    const s = await t.statuses(ids.past)
    assert.deepEqual([s[ids.A], s[ids.B], s[ids.C]], ['completed', 'completed', 'puffed'])
    const { rows } = await t.owner(`select finalized_at is not null as done from public.challenges where id = $1`, [ids.past])
    assert.equal(rows[0].done, true)
  })

  it('makes the canceled challenge exempt, with no Puffs', async () => {
    const s = await t.statuses(ids.rained)
    assert.equal(s[ids.C], 'exempt')
    assert.ok(!Object.values(s).includes('puffed'))
  })

  it('marks this week’s on-time clip completed and leaves the rest pending', async () => {
    const s = await t.statuses(ids.open)
    assert.deepEqual([s[ids.B], s[ids.C]], ['completed', 'pending'])
  })

  it('records every upgrade change in the audit trail', async () => {
    const entries = [...(await t.audit(ids.past)), ...(await t.audit(ids.rained)), ...(await t.audit(ids.open))]
    const upgrade = entries.filter((e) => ['migration', 'deadline'].includes(e.source))
    assert.ok(upgrade.some((e) => e.user_id === ids.C && e.new_status === 'puffed' && e.source === 'deadline'))
    assert.ok(upgrade.some((e) => e.user_id === ids.C && e.new_status === 'exempt' && e.source === 'migration'))
    assert.ok(upgrade.some((e) => e.user_id === ids.B && e.new_status === 'completed' && e.source === 'migration'))
  })
})
