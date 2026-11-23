import type { MemberStats } from '../data/stats'

export type LeaderboardSort = 'landed' | 'streak' | 'rate'

export const LEADERBOARD_SORTS: { value: LeaderboardSort; label: string; rule: string }[] = [
  { value: 'landed', label: 'Landed', rule: 'Most tricks landed. Ties: fewer Puffs, then the longer current streak.' },
  { value: 'streak', label: 'Streak', rule: 'Longest current streak. Ties: best streak ever, then most landed.' },
  {
    value: 'rate',
    label: 'Rate',
    rule: 'Highest completion %. Ties: more challenges decided. Skaters with no results yet go last.',
  },
]

type Key = (s: MemberStats) => number[]

// Larger is better for every number in a key.
const KEYS: Record<LeaderboardSort, Key> = {
  landed: (s) => [s.completed, -s.puffs, s.currentStreak],
  streak: (s) => [s.currentStreak, s.longestStreak, s.completed],
  rate: (s) => [s.completionPct ?? -1, s.completed + s.puffs],
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]
  return 0
}

export type Ranked = { rank: number; stats: MemberStats }

/**
 * Sorted best-first. Equal keys share a rank ("1, 1, 3"), listed by name.
 */
export function rankMembers(members: MemberStats[], sort: LeaderboardSort): Ranked[] {
  const key = KEYS[sort]
  const sorted = [...members].sort(
    (a, b) => compareKeys(key(a), key(b)) || a.displayName.localeCompare(b.displayName),
  )
  const ranked: Ranked[] = []
  sorted.forEach((stats, i) => {
    const tied = i > 0 && compareKeys(key(sorted[i - 1]), key(stats)) === 0
    ranked.push({ rank: tied ? ranked[i - 1].rank : i + 1, stats })
  })
  return ranked
}

/** "86%" or "–" when nothing is decided yet. */
export function formatPct(pct: number | null): string {
  return pct === null ? '–' : `${pct}%`
}

/** "6 landed · 1 Puff · 86%" */
export function statsLine(s: MemberStats): string {
  return `${s.completed} landed · ${s.puffs} ${s.puffs === 1 ? 'Puff' : 'Puffs'} · ${formatPct(s.completionPct)}`
}
