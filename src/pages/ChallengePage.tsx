import { useCallback } from 'react'
import { useLocation, useParams } from 'react-router'
import { ChallengeView } from '../components/challenge/ChallengeView'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { fetchChallenge } from '../data/challenges'
import { friendlyError } from '../lib/errors'
import { useAsyncData } from '../lib/useAsyncData'

/** /challenges/:challengeId — any challenge the viewer can see, including past and canceled ones. */
export function ChallengePage() {
  const { challengeId } = useParams()
  const location = useLocation()
  const notice = (location.state as { notice?: string } | null)?.notice ?? null

  const load = useCallback(() => fetchChallenge(challengeId!), [challengeId])
  const challenge = useAsyncData(load)

  if (challenge.error && !challenge.data) {
    return (
      <EmptyState
        title="Couldn’t load it"
        action={
          <Button variant="ghost" onClick={challenge.reload}>
            Try again
          </Button>
        }
      >
        {friendlyError(challenge.error)}
      </EmptyState>
    )
  }
  if (challenge.data === undefined) return <p>Loading…</p>
  if (challenge.data === null) {
    return <EmptyState title="Challenge not found">It may have been discarded, or it’s not in your crew.</EmptyState>
  }

  return <ChallengeView challenge={challenge.data} onChanged={challenge.reload} initialNotice={notice} />
}
