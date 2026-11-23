import type { Challenge } from '../types/database'
import { getIsoWeek } from './week'

/**
 * Where a challenge is in its life. Only draft/published/canceled are stored;
 * the rest comes from the dates compared with `now`.
 */
export type ChallengePhase = 'draft' | 'scheduled' | 'active' | 'closed' | 'canceled'

export function challengePhase(c: Pick<Challenge, 'status' | 'starts_at' | 'deadline'>, now: number): ChallengePhase {
  if (c.status === 'draft') return 'draft'
  if (c.status === 'canceled') return 'canceled'
  if (now < Date.parse(c.starts_at)) return 'scheduled'
  if (now < Date.parse(c.deadline)) return 'active'
  return 'closed'
}

/**
 * Mirrors private.submission_grace() in the database: how long after the deadline
 * an on-time upload can still be recorded, and when the server finalizes results.
 * Display only — the database decides.
 */
export const SUBMISSION_GRACE_MS = 5 * 60 * 1000

/** Published and its deadline hasn't passed (scheduled or active). */
export function isOpen(c: Challenge, now: number): boolean {
  return c.status === 'published' && now < Date.parse(c.deadline)
}

export function challengeWeek(c: Pick<Challenge, 'starts_at'>): number {
  return getIsoWeek(new Date(c.starts_at)).week
}

export const PHASE_DISPLAY: Record<ChallengePhase, { label: string; tone: 'lime' | 'muted' | 'danger'; solid: boolean }> = {
  draft: { label: 'Draft', tone: 'muted', solid: true },
  scheduled: { label: 'Upcoming', tone: 'muted', solid: false },
  active: { label: 'Live', tone: 'lime', solid: true },
  closed: { label: 'Closed', tone: 'muted', solid: false },
  canceled: { label: 'Canceled', tone: 'danger', solid: false },
}
