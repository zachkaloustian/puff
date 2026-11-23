import { useCallback } from 'react'
import { Link } from 'react-router'
import { ChallengeView } from '../components/challenge/ChallengeView'
import { Button, ButtonLink } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { FormMessage } from '../components/ui/FormMessage'
import { PageHeader } from '../components/ui/PageHeader'
import { useActiveCrew } from '../crew/crewContext'
import { fetchCrewChallenges } from '../data/challenges'
import { isOpen } from '../lib/challenge'
import { friendlyError } from '../lib/errors'
import { useAsyncData } from '../lib/useAsyncData'
import { useNow } from '../lib/useNow'
import { getIsoWeek } from '../lib/week'
import styles from './HomePage.module.css'

export function HomePage() {
  const crew = useActiveCrew()
  const now = useNow()

  const load = useCallback(() => fetchCrewChallenges(crew.id), [crew.id])
  const challenges = useAsyncData(load)

  if (challenges.error && !challenges.data) {
    return (
      <div className={styles.stack}>
        <FormMessage>{friendlyError(challenges.error)}</FormMessage>
        <Button variant="ghost" onClick={challenges.reload}>
          Try again
        </Button>
      </div>
    )
  }
  if (!challenges.data) return <p className={styles.muted}>Loading this week…</p>

  const list = challenges.data
  // The database allows at most one open (scheduled or active) challenge per crew.
  const current = list.find((c) => isOpen(c, now))
  if (current) return <ChallengeView challenge={current} onChanged={challenges.reload} />

  // Drafts are only ever visible to the person writing them, so these are yours.
  const drafts = list.filter((c) => c.status === 'draft').length
  const last = list.find((c) => c.status !== 'draft')

  return (
    <>
      <PageHeader kicker={`Week ${getIsoWeek(new Date(now)).week} · ${crew.name}`} title="No challenge yet" />
      <EmptyState
        title="Set this week’s challenge"
        action={
          <ButtonLink to="/challenges/new" size="lg">
            Create a challenge
          </ButtonLink>
        }
      >
        Nobody has set one yet. Film yourself landing a trick, name it, and publish it. The first one in sets the week.
      </EmptyState>

      <div className={styles.links}>
        {drafts > 0 && (
          <Link to="/history">
            You have {drafts} {drafts === 1 ? 'draft' : 'drafts'} — open History to publish
          </Link>
        )}
        {last && <Link to={`/challenges/${last.id}`}>Last challenge: {last.title} →</Link>}
      </div>
    </>
  )
}
