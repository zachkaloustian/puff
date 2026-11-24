// supabase/maintenance/reset_all_data.sql empties every app table and leaves the
// app working: new people can sign up, start a crew and run a challenge.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, it } from 'node:test'
import { createTestDb } from './harness.mjs'

const RESET = readFileSync(new URL('../maintenance/reset_all_data.sql', import.meta.url), 'utf8')

let t
before(async () => {
  t = await createTestDb()
})
after(() => t.close())

describe('reset_all_data.sql', () => {
  it('wipes accounts, crews, challenges, clips, reactions and history', async () => {
    // Some of everything.
    const { admin, members, crew, challenge } = await t.liveChallenge({ memberCount: 2 })
    await t.submitClip(members[0], crew, challenge)
    const sub = (await t.owner(`select id from public.challenge_submissions`)).rows[0].id
    await t.as(members[1], `select public.toggle_reaction($1, '🔥')`, [sub])
    await t.as(admin, `select public.admin_set_participant_status($1, $2, 'exempt', 'Testing the reset')`, [challenge, members[1]])

    const results = await t.db.exec(RESET)
    const counts = results.at(-1).rows[0]
    for (const [table, n] of Object.entries(counts)) assert.equal(Number(n), 0, `${table} should be empty`)
  })

  it('leaves the app working for brand-new people', async () => {
    const { members, crew, challenge } = await t.liveChallenge({ memberCount: 1 })
    await t.submitClip(members[0], crew, challenge)
    assert.equal((await t.statuses(challenge))[members[0]], 'completed')
    const stats = await t.as(members[0], `select completed from public.crew_member_stats($1) where user_id = $2`, [crew, members[0]])
    assert.equal(stats.rows[0].completed, 1)
  })
})
