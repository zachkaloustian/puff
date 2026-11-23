import { useCallback, useState } from 'react'
import { useAuth } from '../auth/authContext'
import { MemberRow } from '../components/crew/MemberRow'
import { StatsRules } from '../components/stats/StatsGrid'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { PageHeader } from '../components/ui/PageHeader'
import { useActiveCrew } from '../crew/crewContext'
import { fetchCrewStats, type MemberStats } from '../data/stats'
import { friendlyError } from '../lib/errors'
import { LEADERBOARD_SORTS, formatPct, rankMembers, statsLine, type LeaderboardSort } from '../lib/leaderboard'
import { useAsyncData } from '../lib/useAsyncData'
import styles from './LeaderboardPage.module.css'

const SCORE: Record<LeaderboardSort, (s: MemberStats) => string> = {
  landed: (s) => String(s.completed),
  streak: (s) => String(s.currentStreak),
  rate: (s) => formatPct(s.completionPct),
}

export function LeaderboardPage() {
  const { user } = useAuth()
  const crew = useActiveCrew()
  const [sort, setSort] = useState<LeaderboardSort>('landed')

  const load = useCallback(() => fetchCrewStats(crew.id), [crew.id])
  const stats = useAsyncData(load)

  const rule = LEADERBOARD_SORTS.find((s) => s.value === sort)!.rule
  const anyResults = stats.data?.some((s) => s.completed + s.puffs > 0)

  return (
    <>
      <PageHeader kicker={crew.name} title="Leaderboard" subtitle="Who’s landing, who’s getting Puffed." />

      <div className={styles.sorts} role="radiogroup" aria-label="Rank by">
        {LEADERBOARD_SORTS.map((s) => (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={sort === s.value}
            className={`${styles.sort} ${sort === s.value ? styles.sortActive : ''}`}
            onClick={() => setSort(s.value)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className={styles.rule}>{rule}</p>

      {stats.error && !stats.data ? (
        <EmptyState
          title="Couldn’t load the leaderboard"
          action={
            <Button variant="ghost" onClick={stats.reload}>
              Try again
            </Button>
          }
        >
          {friendlyError(stats.error)}
        </EmptyState>
      ) : !stats.data ? (
        <p className={styles.muted}>Loading the leaderboard…</p>
      ) : (
        <>
          {!anyResults && (
            <p className={styles.muted}>
              No finished challenges yet. Rankings fill in once the crew starts landing tricks (or taking Puffs).
            </p>
          )}
          <ol className={styles.list}>
            {rankMembers(stats.data, sort).map(({ rank, stats: s }) => (
              <MemberRow
                key={s.userId}
                to={`/crew/members/${s.userId}`}
                leading={rank}
                name={s.displayName}
                handle={s.username}
                avatarPath={s.avatarPath}
                isYou={s.userId === user?.id}
                meta={statsLine(s)}
                trailing={
                  <span className={`${styles.score} ${rank === 1 && anyResults ? styles.top : ''}`}>
                    {SCORE[sort](s)}
                  </span>
                }
              />
            ))}
          </ol>
          <StatsRules />
        </>
      )}
    </>
  )
}
