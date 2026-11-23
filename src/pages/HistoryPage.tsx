import { useCallback } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/authContext'
import { Button, ButtonLink } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { PageHeader } from '../components/ui/PageHeader'
import { Stamp } from '../components/ui/Stamp'
import { useActiveCrew } from '../crew/crewContext'
import { fetchClipCounts, fetchCrewChallenges, fetchParticipants, type Participant } from '../data/challenges'
import { PHASE_DISPLAY, challengePhase, challengeWeek } from '../lib/challenge'
import { friendlyError } from '../lib/errors'
import { formatDateTime } from '../lib/time'
import { useAsyncData } from '../lib/useAsyncData'
import { useNow } from '../lib/useNow'
import type { Challenge } from '../types/database'
import styles from './HistoryPage.module.css'

async function loadHistory(crewId: string) {
  const challenges = await fetchCrewChallenges(crewId)
  const published = challenges.filter((c) => c.status !== 'draft').map((c) => c.id)
  const [participants, clipCounts] = await Promise.all([fetchParticipants(published), fetchClipCounts(published)])
  return { challenges, participants, clipCounts }
}

export function HistoryPage() {
  const { user } = useAuth()
  const crew = useActiveCrew()
  const now = useNow()
  const isAdmin = crew.role === 'admin'

  const load = useCallback(() => loadHistory(crew.id), [crew.id])
  const history = useAsyncData(load)

  return (
    <>
      <PageHeader kicker={crew.name} title="History" subtitle="Every challenge, every make, every Puff." />

      {isAdmin && (
        <div className={styles.newRow}>
          <ButtonLink to="/challenges/new" variant="ghost" block>
            New challenge
          </ButtonLink>
        </div>
      )}

      {history.error && !history.data ? (
        <EmptyState
          title="Couldn’t load history"
          action={
            <Button variant="ghost" onClick={history.reload}>
              Try again
            </Button>
          }
        >
          {friendlyError(history.error)}
        </EmptyState>
      ) : !history.data ? (
        <p className={styles.muted}>Loading…</p>
      ) : history.data.challenges.length === 0 ? (
        <EmptyState title="Nothing yet">
          {isAdmin ? 'Create the first challenge for the crew.' : 'Past challenges and their Puffs show up here.'}
        </EmptyState>
      ) : (
        <ol className={styles.weeks}>
          {history.data.challenges.map((c) => (
            <HistoryRow
              key={c.id}
              challenge={c}
              participants={history.data!.participants.get(c.id) ?? []}
              clips={history.data!.clipCounts.get(c.id) ?? 0}
              userId={user?.id}
              now={now}
            />
          ))}
        </ol>
      )}
    </>
  )
}

const YOUR_RESULT = {
  completed: 'you landed it',
  puffed: 'you got Puffed',
  pending: 'you’re still pending',
  exempt: 'you were excused',
} as const

type HistoryRowProps = {
  challenge: Challenge
  participants: Participant[]
  clips: number
  userId: string | undefined
  now: number
}

function HistoryRow({ challenge, participants, clips, userId, now }: HistoryRowProps) {
  const phase = challengePhase(challenge, now)
  const display = PHASE_DISPLAY[phase]
  const completed = participants.filter((p) => p.status === 'completed').length
  const puffed = participants.filter((p) => p.status === 'puffed')

  const mine = participants.find((p) => p.userId === userId)
  let summary: string
  switch (phase) {
    case 'draft':
      summary = 'Draft · only admins can see this'
      break
    case 'scheduled':
      summary = `Starts ${formatDateTime(challenge.starts_at)}`
      break
    case 'active':
      summary = `${completed}/${participants.length} completed · due ${formatDateTime(challenge.deadline)}`
      break
    case 'closed':
      summary = `${completed}/${participants.length} completed`
      break
    case 'canceled':
      summary = 'Canceled · no Puffs'
      break
  }
  const extra = [
    phase !== 'draft' && phase !== 'scheduled' && `${clips} ${clips === 1 ? 'clip' : 'clips'}`,
    mine && (phase === 'active' || (phase === 'closed' && mine.status !== 'pending')) && YOUR_RESULT[mine.status],
  ].filter(Boolean)

  return (
    <li>
      <Link to={`/challenges/${challenge.id}`} className={styles.week}>
        <div className={styles.weekNumber} aria-label={`Week ${challengeWeek(challenge)}`}>
          <span className={styles.wk}>Wk</span>
          {String(challengeWeek(challenge)).padStart(2, '0')}
        </div>
        <div className={styles.body}>
          <div className={styles.titleRow}>
            <h2 className={`${styles.title} ${phase === 'canceled' ? styles.struck : ''}`}>{challenge.title}</h2>
            <Stamp tone={display.tone} solid={display.solid}>
              {display.label}
            </Stamp>
          </div>
          <p className={styles.tally}>{[summary, ...extra].join(' · ')}</p>
          {phase === 'closed' && (
            <div className={styles.puffs}>
              {!challenge.finalized_at ? (
                <Stamp tone="muted">Finalizing results</Stamp>
              ) : puffed.length === 0 ? (
                <Stamp tone="lime">Clean week</Stamp>
              ) : (
                puffed.map((p) => (
                  <Stamp key={p.userId} tone="danger">
                    Puff · {p.displayName?.split(' ')[0] ?? 'Former member'}
                  </Stamp>
                ))
              )}
            </div>
          )}
        </div>
      </Link>
    </li>
  )
}
