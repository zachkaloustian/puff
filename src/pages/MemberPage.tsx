import { useCallback } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../auth/authContext'
import { StatusTag } from '../components/challenge/StatusTag'
import { StatsGrid, StatsRules } from '../components/stats/StatsGrid'
import { Avatar } from '../components/ui/Avatar'
import { Button, ButtonLink } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { SectionLabel } from '../components/ui/SectionLabel'
import { Stamp } from '../components/ui/Stamp'
import { useActiveCrew, useCrew } from '../crew/crewContext'
import { fetchMemberHistory, type MemberResult } from '../data/challenges'
import { fetchCrewStats } from '../data/stats'
import { friendlyError } from '../lib/errors'
import { formatDateTime } from '../lib/time'
import { useAsyncData } from '../lib/useAsyncData'
import { useNow } from '../lib/useNow'
import styles from './MemberPage.module.css'

async function loadMember(userId: string, crewId: string) {
  const [stats, history] = await Promise.all([fetchCrewStats(crewId), fetchMemberHistory(userId, crewId)])
  return { stats: stats.find((s) => s.userId === userId) ?? null, history }
}

/**
 * /crew/members/:userId[?crew=id] — one skater's stats and challenge history in a crew
 * (the given one if you're in it, otherwise the active crew).
 */
export function MemberPage() {
  const { userId } = useParams()
  const { user } = useAuth()
  const { crews } = useCrew()
  const [params] = useSearchParams()
  const activeCrew = useActiveCrew()
  const crew = crews?.find((c) => c.id === params.get('crew')) ?? activeCrew
  const now = useNow()

  const load = useCallback(() => loadMember(userId!, crew.id), [userId, crew.id])
  const member = useAsyncData(load)

  if (member.error && !member.data) {
    return (
      <EmptyState
        title="Couldn’t load this skater"
        action={
          <Button variant="ghost" onClick={member.reload}>
            Try again
          </Button>
        }
      >
        {friendlyError(member.error)}
      </EmptyState>
    )
  }
  if (!member.data) return <p className={styles.muted}>Loading…</p>

  const { stats, history } = member.data
  if (!stats) {
    return (
      <EmptyState
        title="Not in this crew"
        action={
          <ButtonLink to="/crew" variant="ghost">
            Back to the crew
          </ButtonLink>
        }
      >
        They may have left {crew.name}, or they were never in it.
      </EmptyState>
    )
  }

  const isYou = stats.userId === user?.id
  const joined = new Date(stats.joinedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

  return (
    <>
      <header className={styles.header}>
        <Avatar name={stats.displayName} path={stats.avatarPath} size="xl" highlight={isYou} />
        <div className={styles.identity}>
          <h1 className={styles.name}>{stats.displayName}</h1>
          <p className={styles.meta}>
            @{stats.username} · joined {joined}
          </p>
          <div className={styles.tags}>
            {stats.role === 'admin' && <Stamp tone="lime">Admin</Stamp>}
            {isYou && <Stamp tone="muted">You</Stamp>}
          </div>
        </div>
      </header>

      <StatsGrid stats={stats} />
      <StatsRules exempt={stats.exempt} />

      <SectionLabel aside={history.length || undefined}>Challenges</SectionLabel>
      {history.length === 0 ? (
        <p className={styles.muted}>
          {isYou ? 'You haven’t' : `${stats.displayName} hasn’t`} been in a challenge in {crew.name} yet.
        </p>
      ) : (
        <ol className={styles.list}>
          {history.map((r) => (
            <ResultRow key={r.challenge.id} result={r} now={now} />
          ))}
        </ol>
      )}
    </>
  )
}

function ResultRow({ result, now }: { result: MemberResult; now: number }) {
  const { challenge } = result
  const canceled = challenge.status === 'canceled'
  const open = !canceled && now < Date.parse(challenge.deadline)

  const notes = [
    canceled ? 'Canceled · doesn’t count' : open ? `Due ${formatDateTime(challenge.deadline)}` : formatDateTime(challenge.deadline),
    result.hasClip && 'Clip',
    result.adminOverride && 'Set by an admin',
  ].filter(Boolean)

  return (
    <li>
      <Link to={`/challenges/${challenge.id}`} className={styles.row}>
        <div className={styles.rowBody}>
          <p className={`${styles.title} ${canceled ? styles.struck : ''}`}>{challenge.title}</p>
          <p className={styles.notes}>{notes.join(' · ')}</p>
        </div>
        {canceled ? (
          <Stamp tone="muted">Canceled</Stamp>
        ) : result.status === 'pending' && !open ? (
          <Stamp tone="muted">Finalizing</Stamp>
        ) : (
          <StatusTag status={result.status} />
        )}
      </Link>
    </li>
  )
}
