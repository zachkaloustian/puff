import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../../auth/authContext'
import { useCrew } from '../../crew/crewContext'
import {
  cancelChallenge,
  correctParticipantStatus,
  fetchParticipants,
  fetchStatusHistory,
  finalizeChallengeIfDue,
  publishChallenge,
  type Participant,
} from '../../data/challenges'
import { fetchDemoReactions, fetchReactions, toggleDemoReaction } from '../../data/reactions'
import { fetchSubmissions, signVideoUrl } from '../../data/submissions'
import { SUBMISSION_GRACE_MS, challengePhase } from '../../lib/challenge'
import { friendlyError } from '../../lib/errors'
import { formatDateTime } from '../../lib/time'
import { useAsyncData } from '../../lib/useAsyncData'
import { useNow } from '../../lib/useNow'
import type { Challenge, ParticipantStatus } from '../../types/database'
import { Button, ButtonLink } from '../ui/Button'
import { FormMessage } from '../ui/FormMessage'
import { ChallengeHero } from './ChallengeHero'
import { ClipFeed } from './ClipFeed'
import { ReactionBar } from './ReactionBar'
import { CrewProgress } from './CrewProgress'
import { StatusCorrection } from './StatusCorrection'
import { StatusHistory } from './StatusHistory'
import { SubmitClipPanel } from './SubmitClipPanel'
import styles from './ChallengeView.module.css'

type Notice = { tone: 'error' | 'success'; text: string }

type ChallengeViewProps = {
  challenge: Challenge
  /** Called after an action changed the challenge itself, so the parent refetches it. */
  onChanged: () => void
  initialNotice?: string | null
}

// setTimeout can't wait longer than ~24.8 days.
const MAX_TIMER_MS = 2_147_483_647

const STATUS_WORD: Record<ParticipantStatus, string> = {
  completed: 'Completed',
  puffed: 'Puffed',
  exempt: 'Excused',
  pending: 'automatic',
}

/** A challenge with its crew's statuses and its controls (for its setter and crew admins). Used by Home and the detail page. */
export function ChallengeView({ challenge, onChanged, initialNotice }: ChallengeViewProps) {
  const { user } = useAuth()
  const { crews } = useCrew()
  const navigate = useNavigate()
  const now = useNow()

  const isAdmin = crews?.find((c) => c.id === challenge.crew_id)?.role === 'admin'
  const phase = challengePhase(challenge, now)
  const finalized = Boolean(challenge.finalized_at)

  const loadParticipants = useCallback(
    () => fetchParticipants([challenge.id]).then((byId) => byId.get(challenge.id) ?? []),
    [challenge.id],
  )
  // Drafts have no participants yet.
  const participants = useAsyncData(challenge.status === 'draft' ? null : loadParticipants)
  const { reload: reloadParticipants } = participants

  const loadSubmissions = useCallback(() => fetchSubmissions(challenge.id), [challenge.id])
  const submissions = useAsyncData(challenge.status === 'draft' ? null : loadSubmissions)

  // Keyed by the clip ids, so re-signing playback links doesn't refetch reactions.
  const clipIds = submissions.data?.map((s) => s.id).join(',')
  const loadReactions = useCallback(() => fetchReactions(clipIds ? clipIds.split(',') : []), [clipIds])
  const reactions = useAsyncData(clipIds === undefined ? null : loadReactions)

  const loadCorrections = useCallback(() => fetchStatusHistory(challenge.id, ['admin']), [challenge.id])
  const corrections = useAsyncData(challenge.status === 'draft' ? null : loadCorrections)
  const { reload: reloadCorrections } = corrections

  const demoPath = challenge.demo_video_path
  const loadDemoUrl = useCallback(() => signVideoUrl(demoPath!), [demoPath])
  const demoExpired = Boolean(challenge.demo_expired_at)
  const demoUrl = useAsyncData(demoPath && !demoExpired ? loadDemoUrl : null)

  // Reactions on the trick video (published challenges only).
  const loadDemoReactions = useCallback(() => fetchDemoReactions(challenge.id), [challenge.id])
  const demoReactions = useAsyncData(challenge.published_at && demoPath ? loadDemoReactions : null)

  // The database decides every status. The app only refreshes at the moments
  // things can change, and — as a fallback to the scheduled job — asks the server
  // to finalize once the deadline + grace has passed. Attempted once per screen,
  // so a skewed device clock can't make it loop.
  const finalizeAttempted = useRef(false)
  useEffect(() => {
    if (challenge.status !== 'published' || challenge.finalized_at) return
    const start = Date.parse(challenge.starts_at)
    const end = Date.parse(challenge.deadline)
    const nowMs = Date.now()
    const timers: number[] = []
    const at = (time: number, fn: () => void) => {
      const delay = Math.max(0, time - nowMs)
      if (delay <= MAX_TIMER_MS) timers.push(window.setTimeout(fn, delay))
    }

    if (start > nowMs) at(start + 1000, reloadParticipants)
    if (end > nowMs) at(end + 1000, reloadParticipants)
    if (!finalizeAttempted.current) {
      at(end + SUBMISSION_GRACE_MS + 2000, () => {
        finalizeAttempted.current = true
        void finalizeChallengeIfDue(challenge.id)
          .catch(() => false)
          .then(() => {
            reloadParticipants()
            reloadCorrections()
            onChanged()
          })
      })
    }
    return () => timers.forEach((id) => window.clearTimeout(id))
  }, [
    challenge.id,
    challenge.status,
    challenge.starts_at,
    challenge.deadline,
    challenge.finalized_at,
    reloadParticipants,
    reloadCorrections,
    onChanged,
  ])

  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(initialNotice ? { tone: 'error', text: initialNotice } : null)
  const [correcting, setCorrecting] = useState<string | null>(null)

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      if (success) setNotice({ tone: 'success', text: success })
    } catch (err) {
      setNotice({ tone: 'error', text: friendlyError(err) })
    } finally {
      setBusy(false)
    }
  }

  const publish = () =>
    window.confirm('Publish this challenge? You’ll be this week’s setter, and everyone currently in the crew will be in it.') &&
    run(async () => {
      await publishChallenge(challenge.id)
      onChanged()
    }, 'Published. The crew can see it now.')

  const cancel = () => {
    if (challenge.status === 'draft') {
      return (
        window.confirm('Discard this draft?') &&
        run(async () => {
          await cancelChallenge(challenge.id)
          navigate('/history', { replace: true })
        })
      )
    }
    return (
      window.confirm('Cancel this challenge? Nobody gets a Puff for it. This can’t be undone.') &&
      run(async () => {
        await cancelChallenge(challenge.id)
        onChanged()
        reloadParticipants()
      }, 'Challenge canceled. Nobody gets a Puff for it.')
    )
  }

  async function saveCorrection(userId: string, name: string, status: ParticipantStatus, reason: string) {
    await correctParticipantStatus(challenge.id, userId, status, reason) // errors shown in the form
    setCorrecting(null)
    reloadParticipants()
    reloadCorrections()
    setNotice({
      tone: 'success',
      text:
        status === 'pending'
          ? `${name} is back on automatic. Saved to the history.`
          : `${name} is now ${STATUS_WORD[status]}. Saved to the history.`,
    })
  }

  const list = participants.data ?? []
  const me = list.find((p) => p.userId === user?.id)
  const clips = submissions.data ?? []
  const myClip = clips.find((s) => s.userId === user?.id)
  const clipTimes = new Map(clips.map((s) => [s.userId, s.submittedAt]))
  // The setter runs their own challenge; admins can only cancel it (moderation).
  const isSetter = Boolean(user) && challenge.created_by === user?.id
  const editable = phase === 'draft' || phase === 'scheduled' || phase === 'active'
  const canEdit = isSetter && editable
  const canCancel = editable && (isSetter || (isAdmin && phase !== 'draft'))
  const canCorrect = isAdmin && challenge.status !== 'draft'

  // Participants can submit or replace their clip until the deadline. Whoever
  // filmed the trick video already landed it, so they don't need to.
  const isDemoUploader = Boolean(user) && challenge.demo_uploaded_by === user?.id
  const canSubmit =
    phase === 'active' &&
    Boolean(me) &&
    Boolean(user) &&
    !isDemoUploader &&
    // Wait for the clip list (to offer "Replace"), but never let a failed load hide the
    // button: the server replaces an existing clip either way.
    (submissions.data !== undefined || submissions.error !== null)
  const demoByName = isDemoUploader
    ? 'you'
    : (list.find((p) => p.userId === challenge.demo_uploaded_by)?.displayName ?? null)

  const nameOf = (userId: string | null) =>
    userId === null ? null : (list.find((p) => p.userId === userId)?.displayName ?? 'A former member')

  return (
    <>
      <ChallengeHero
        challenge={challenge}
        now={now}
        demo={
          demoPath
            ? {
                url: demoExpired ? null : demoUrl.data,
                byName: demoByName,
                onReload: demoUrl.reload,
                expired: demoExpired,
                footer: demoReactions.data && (
                  <ReactionBar
                    key={`reactions:${demoPath}`}
                    onToggle={(emoji) => toggleDemoReaction(challenge.id, emoji)}
                    reactions={demoReactions.data}
                    currentUserId={user?.id}
                    nameOf={(id) => nameOf(id) ?? 'Someone'}
                  />
                ),
              }
            : undefined
        }
        action={
          canSubmit ? (
            <SubmitClipPanel
              challenge={challenge}
              userId={user!.id}
              existing={myClip}
              onSubmitted={() => {
                submissions.reload()
                reactions.reload()
                reloadParticipants()
              }}
            />
          ) : undefined
        }
      />

      {canCancel && (
        <div className={styles.adminBar} role="group" aria-label="Challenge actions">
          {canEdit && phase === 'draft' && (
            <Button onClick={() => void publish()} disabled={busy || !demoPath}>
              Publish
            </Button>
          )}
          {canEdit && (
            <ButtonLink to={`/challenges/${challenge.id}/edit`} variant="ghost">
              Edit
            </ButtonLink>
          )}
          <Button variant="ghost" className={styles.danger} onClick={() => void cancel()} disabled={busy}>
            {phase === 'draft' ? 'Discard' : 'Cancel challenge'}
          </Button>
        </div>
      )}

      {notice && <FormMessage tone={notice.tone}>{notice.text}</FormMessage>}

      <p className={styles.note}>{phaseNote(challenge, phase, me, participants.data !== undefined)}</p>

      {challenge.status !== 'draft' &&
        (participants.error && !participants.data ? (
          <div className={styles.stack}>
            <FormMessage>{friendlyError(participants.error)}</FormMessage>
            <Button variant="ghost" onClick={reloadParticipants}>
              Try again
            </Button>
          </div>
        ) : !participants.data ? (
          <p className={styles.note}>Loading the crew…</p>
        ) : (
          <CrewProgress
            participants={list}
            currentUserId={user?.id}
            clipTimes={clipTimes}
            memberLink={(id) => `/crew/members/${id}?crew=${challenge.crew_id}`}
            renderAction={
              canCorrect
                ? (p) => {
                    // Former members can't be corrected; admins can't correct themselves.
                    if (!p.displayName || p.userId === user?.id) return null
                    if (correcting === p.userId) {
                      return (
                        <StatusCorrection
                          participant={p}
                          finalized={finalized}
                          canceled={challenge.status === 'canceled'}
                          onSave={(status, reason) => saveCorrection(p.userId, p.displayName!, status, reason)}
                          onClose={() => setCorrecting(null)}
                        />
                      )
                    }
                    return (
                      <div className={styles.rowAction}>
                        <button type="button" className={styles.mark} onClick={() => setCorrecting(p.userId)}>
                          Correct status
                        </button>
                      </div>
                    )
                  }
                : undefined
            }
          />
        ))}

      {corrections.data && corrections.data.length > 0 && (
        <StatusHistory entries={corrections.data} nameOf={nameOf} />
      )}

      {challenge.status !== 'draft' &&
        (submissions.error && !submissions.data ? (
          <div className={styles.stack}>
            <FormMessage>{friendlyError(submissions.error)}</FormMessage>
            <Button variant="ghost" onClick={submissions.reload}>
              Reload clips
            </Button>
          </div>
        ) : submissions.data ? (
          <ClipFeed
            submissions={clips}
            currentUserId={user?.id}
            onReload={submissions.reload}
            reactions={reactions.data}
            nameOf={(id) => nameOf(id) ?? 'Someone'}
            emptyText={phase === 'active' || phase === 'scheduled' ? 'No clips yet. First one in sets the bar.' : 'No clips were submitted.'}
          />
        ) : null)}

      {reactions.error && !reactions.data && (
        <div className={styles.stack}>
          <FormMessage>Reactions didn’t load. {friendlyError(reactions.error)}</FormMessage>
          <Button variant="ghost" onClick={reactions.reload}>
            Reload reactions
          </Button>
        </div>
      )}
    </>
  )
}

function phaseNote(
  challenge: Challenge,
  phase: ReturnType<typeof challengePhase>,
  me: Participant | undefined,
  loaded: boolean,
) {
  switch (phase) {
    case 'draft':
      return challenge.demo_video_path
        ? 'Draft — only you can see it. First to publish sets this week’s challenge, and everyone currently in the crew is in.'
        : 'Draft — add a video of you landing the trick (tap Edit) before you can publish.'
    case 'scheduled':
      return `Starts ${formatDateTime(challenge.starts_at)}. Everyone below is in.`
    case 'active':
      if (loaded && !me) return 'You’re not part of this one, so you’re in from the next challenge.'
      if (me?.joinedLate && me.status === 'pending') {
        return 'You joined mid-challenge, so you’re in. Upload a clip before the deadline to land it. Miss it and you’re excused, no Puff.'
      }
      return 'Upload your clip before the deadline and you’re COMPLETED. No clip, and you take the Puff.'
    case 'closed':
      return challenge.finalized_at
        ? 'Final results. Puffs are locked in — only an admin correction can change them.'
        : 'The deadline has passed. Results are being finalized: anyone without an on-time clip gets PUFFED.'
    case 'canceled':
      return challenge.canceled_at
        ? `Canceled ${formatDateTime(challenge.canceled_at)}. Nobody gets a Puff for this one.`
        : 'Canceled. Nobody gets a Puff for this one.'
  }
}
