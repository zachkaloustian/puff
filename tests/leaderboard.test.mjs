// Leaderboard ordering and tie handling (src/lib/leaderboard.ts).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

const { rankMembers, formatPct } = await import('../src/lib/leaderboard.ts')

const member = (displayName, s) => ({
  userId: displayName,
  username: displayName.toLowerCase(),
  displayName,
  role: 'member',
  joinedAt: '2026-01-01T00:00:00Z',
  completed: 0,
  puffs: 0,
  exempt: 0,
  completionPct: null,
  currentStreak: 0,
  longestStreak: 0,
  ...s,
})

const crew = [
  member('Ana', { completed: 5, puffs: 1, completionPct: 83, currentStreak: 3, longestStreak: 4 }),
  member('Ben', { completed: 5, puffs: 2, completionPct: 71, currentStreak: 5, longestStreak: 5 }),
  member('Cy', { completed: 2, puffs: 0, completionPct: 100, currentStreak: 2, longestStreak: 2 }),
  member('Dee', {}), // just joined
  member('Eli', { completed: 5, puffs: 1, completionPct: 83, currentStreak: 3, longestStreak: 4 }),
]
const order = (ranked) => ranked.map((r) => `${r.rank}:${r.stats.displayName}`)

describe('leaderboard', () => {
  it('ranks by landed, then fewer Puffs; exact ties share a rank', () => {
    assert.deepEqual(order(rankMembers(crew, 'landed')), ['1:Ana', '1:Eli', '3:Ben', '4:Cy', '5:Dee'])
  })

  it('ranks by current streak, then best streak, then landed', () => {
    assert.deepEqual(order(rankMembers(crew, 'streak')), ['1:Ben', '2:Ana', '2:Eli', '4:Cy', '5:Dee'])
  })

  it('ranks by completion %, more decided results first on ties, no results last', () => {
    const withTie = [...crew, member('Fay', { completed: 1, puffs: 0, completionPct: 100, currentStreak: 1, longestStreak: 1 })]
    assert.deepEqual(order(rankMembers(withTie, 'rate')), ['1:Cy', '2:Fay', '3:Ana', '3:Eli', '5:Ben', '6:Dee'])
  })

  it('does not reorder the input', () => {
    const copy = [...crew]
    rankMembers(crew, 'rate')
    assert.deepEqual(crew, copy)
  })

  it('formats completion %', () => {
    assert.equal(formatPct(null), '–')
    assert.equal(formatPct(86), '86%')
  })
})
