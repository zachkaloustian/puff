import type { MemberStats } from '../../data/stats'
import { formatPct } from '../../lib/leaderboard'
import styles from './StatsGrid.module.css'

type StatsGridProps = {
  /** Undefined while loading: shows dashes. */
  stats: MemberStats | undefined
}

/** Landed · Puffs · Rate on top, Streak · Best streak below. */
export function StatsGrid({ stats }: StatsGridProps) {
  const show = (n: number | undefined) => (n === undefined ? '–' : n)
  return (
    <dl className={styles.grid} aria-busy={stats === undefined}>
      <div className={styles.wide}>
        <dt>Landed</dt>
        <dd className={stats?.completed ? styles.lime : undefined}>{show(stats?.completed)}</dd>
      </div>
      <div className={styles.wide}>
        <dt>Puffs</dt>
        <dd className={stats?.puffs ? styles.danger : undefined}>{show(stats?.puffs)}</dd>
      </div>
      <div className={styles.wide}>
        <dt>Rate</dt>
        <dd className={stats?.completionPct ? styles.text : undefined}>{stats ? formatPct(stats.completionPct) : '–'}</dd>
      </div>
      <div className={styles.half}>
        <dt>Streak</dt>
        <dd className={stats?.currentStreak ? styles.lime : undefined}>{show(stats?.currentStreak)}</dd>
      </div>
      <div className={styles.half}>
        <dt>Best streak</dt>
        <dd className={stats?.longestStreak ? styles.text : undefined}>{show(stats?.longestStreak)}</dd>
      </div>
    </dl>
  )
}

/** The rules behind the numbers, matching public.crew_member_stats(). */
export function StatsRules({ exempt }: { exempt?: number }) {
  return (
    <details className={styles.rules}>
      <summary>How these are counted</summary>
      <ul>
        <li>
          <strong>Landed</strong> and <strong>Puffs</strong> count each challenge as it stands now, including any admin
          corrections.
        </li>
        <li>
          <strong>Rate</strong> = landed ÷ (landed + Puffs).
        </li>
        <li>
          <strong>Streak</strong> = challenges landed in a row up to the latest one. A Puff resets it to 0.{' '}
          <strong>Best streak</strong> is the longest run ever.
        </li>
        <li>
          Canceled challenges and weeks an admin excused never count against anyone. They don’t break a streak either.
          {exempt ? ` (${exempt} so far.)` : ''}
        </li>
        <li>A challenge that’s still open only counts once a clip is in.</li>
      </ul>
    </details>
  )
}
