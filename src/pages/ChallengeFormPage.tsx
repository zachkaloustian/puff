import { useCallback, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../auth/authContext'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { FormMessage } from '../components/ui/FormMessage'
import { PageHeader } from '../components/ui/PageHeader'
import { TextAreaField } from '../components/ui/TextAreaField'
import { TextField } from '../components/ui/TextField'
import { useActiveCrew } from '../crew/crewContext'
import { UploadProgress } from '../components/video/UploadProgress'
import { VideoPicker, type PickedVideo } from '../components/video/VideoPicker'
import {
  createChallenge,
  fetchChallenge,
  publishChallenge,
  setChallengeDemo,
  updateChallenge,
} from '../data/challenges'
import { deleteUnusedVideo, newDemoPath, signVideoUrl } from '../data/submissions'
import { useVideoUpload } from '../lib/useVideoUpload'
import { challengePhase } from '../lib/challenge'
import { friendlyError } from '../lib/errors'
import {
  defaultChallengeWindow,
  formatDateTime,
  fromLocalInputValue,
  localTimeZone,
  toLocalInputValue,
} from '../lib/time'
import { useAsyncData } from '../lib/useAsyncData'
import { validateChallengeDescription, validateChallengeTitle } from '../lib/validation'
import type { Challenge } from '../types/database'
import styles from './ChallengeFormPage.module.css'

/** /challenges/new and /challenges/:challengeId/edit */
export function ChallengeFormPage() {
  const { challengeId } = useParams()
  const load = useCallback(() => fetchChallenge(challengeId!), [challengeId])
  const existing = useAsyncData(challengeId ? load : null)

  if (!challengeId) return <ChallengeForm />
  if (existing.error) return <FormMessage>{friendlyError(existing.error)}</FormMessage>
  if (existing.data === undefined) return <p className={styles.muted}>Loading…</p>
  if (existing.data === null) return <NotFound />
  // Remount if the challenge changes underneath us.
  return <ChallengeForm key={existing.data.updated_at} challenge={existing.data} />
}

function NotFound() {
  return <EmptyState title="Challenge not found">It may have been discarded, or it’s not in your crew.</EmptyState>
}

type Errors = Partial<Record<'demo' | 'title' | 'description' | 'startsAt' | 'deadline', string>>

function ChallengeForm({ challenge }: { challenge?: Challenge }) {
  const activeCrew = useActiveCrew()
  const { user } = useAuth()
  const navigate = useNavigate()

  const crewId = challenge?.crew_id ?? activeCrew.id
  // Anyone in the crew can start one; only its setter edits it.
  const canEdit = !challenge || challenge.created_by === user?.id

  const [initial] = useState(() =>
    challenge ? { startsAt: challenge.starts_at, deadline: challenge.deadline } : defaultChallengeWindow(new Date()),
  )
  const [title, setTitle] = useState(challenge?.title ?? '')
  const [description, setDescription] = useState(challenge?.description ?? '')
  const [startsAt, setStartsAt] = useState(toLocalInputValue(initial.startsAt))
  const [deadline, setDeadline] = useState(toLocalInputValue(initial.deadline))
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState<'draft' | 'publish' | 'save' | null>(null)
  const [openedAt] = useState(() => Date.now())

  // Trick video: a newly picked file, the upload path chosen for it (kept so a
  // retry resumes), and the draft id if an earlier attempt already created it.
  const { upload, pause, progress } = useVideoUpload()
  const [demo, setDemo] = useState<PickedVideo | null>(null)
  const [demoPath, setDemoPath] = useState<string | null>(null)
  const [savedId, setSavedId] = useState<string | null>(challenge?.id ?? null)
  const storedDemoPath = challenge?.demo_video_path ?? null
  const loadDemoUrl = useCallback(() => signVideoUrl(storedDemoPath!), [storedDemoPath])
  const storedDemo = useAsyncData(storedDemoPath ? loadDemoUrl : null)

  if (!canEdit) {
    return (
      <EmptyState
        title="Not your challenge"
        action={<Link to={`/challenges/${challenge!.id}`}>Back to the challenge</Link>}
      >
        Only the person who set this challenge can edit it.
      </EmptyState>
    )
  }

  const phase = challenge ? challengePhase(challenge, openedAt) : 'draft'
  if (phase === 'closed' || phase === 'canceled') {
    return (
      <EmptyState
        title="Can’t edit this one"
        action={<Link to={`/challenges/${challenge!.id}`}>Back to the challenge</Link>}
      >
        {phase === 'closed' ? 'The deadline has passed, so the results are final.' : 'Canceled challenges are locked.'}
      </EmptyState>
    )
  }

  const isPublished = challenge?.status === 'published'
  const startLocked = isPublished && phase === 'active'

  function validate(publishing: boolean) {
    const next: Errors = {}
    const t = validateChallengeTitle(title)
    const d = validateChallengeDescription(description)
    if (t) next.title = t
    if (d) next.description = d

    const start = fromLocalInputValue(startsAt)
    const end = fromLocalInputValue(deadline)
    if (!start) next.startsAt = 'Pick a start date and time.'
    if (!end) next.deadline = 'Pick a deadline.'
    if (start && end && Date.parse(end) <= Date.parse(start)) next.deadline = 'The deadline has to be after the start.'
    if (end && (publishing || isPublished) && Date.parse(end) <= Date.now()) next.deadline = 'The deadline has to be in the future.'
    if (publishing && !demo && !storedDemoPath) {
      next.demo = 'Add a video of you landing it. The crew needs to see it before you publish.'
    }

    setErrors(next)
    return Object.keys(next).length === 0 && start && end ? { startsAt: start, deadline: end } : null
  }

  async function submit(mode: 'draft' | 'publish' | 'save') {
    setFormError(null)
    const times = validate(mode === 'publish')
    if (!times) return
    const input = { title, description, ...times }

    setPending(mode)
    let id = savedId
    try {
      if (id) {
        await updateChallenge(id, input)
      } else {
        id = await createChallenge(crewId, input)
        setSavedId(id)
      }
    } catch (err) {
      setFormError(friendlyError(err))
      setPending(null)
      return
    }

    if (demo) {
      const path = demoPath ?? newDemoPath(crewId, id, demo.ext)
      setDemoPath(path)
      const result = await upload(demo.file, path, demo.contentType)
      if (!result.ok) {
        setFormError(`${challenge ? 'Changes saved' : 'Saved as a draft'}, but the video isn’t up yet. ${result.message}`)
        setPending(null)
        return
      }
      try {
        const replaced = await setChallengeDemo(id, path)
        if (replaced) void deleteUnusedVideo(replaced).catch(() => {})
      } catch (err) {
        void deleteUnusedVideo(path).catch(() => {})
        setDemoPath(null)
        setFormError(friendlyError(err))
        setPending(null)
        return
      }
    }

    if (mode === 'publish') {
      try {
        await publishChallenge(id)
      } catch (err) {
        // The draft is saved; show the reason on its page so it can be published later.
        navigate(`/challenges/${id}`, { replace: true, state: { notice: `Saved as a draft. ${friendlyError(err)}` } })
        return
      }
    }
    navigate(`/challenges/${id}`, { replace: true })
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submit(challenge ? 'save' : 'draft')
  }

  return (
    <>
      <PageHeader
        kicker={challenge ? (isPublished ? 'Edit live challenge' : 'Edit draft') : 'New challenge'}
        title={challenge ? 'Edit challenge' : 'Set the challenge'}
        subtitle={
          isPublished
            ? 'The crew sees changes right away.'
            : 'First one to publish sets this week’s challenge. Save a draft to finish later.'
        }
      />

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <VideoPicker
          label="Video of the trick"
          chooseLabel="Upload video of the trick"
          hint="Film yourself landing it so the crew knows it’s possible. Needed to publish."
          value={demo}
          onChange={(video) => {
            setDemo(video)
            setDemoPath(null)
            setErrors((e) => ({ ...e, demo: undefined }))
          }}
          current={storedDemoPath ? { url: storedDemo.data, onReload: storedDemo.reload } : undefined}
          disabled={pending !== null}
          error={errors.demo}
        />

        <TextField
          label="What did you land?"
          hint="This is the challenge name the crew sees."
          placeholder="e.g. Kickflip the 5-stair"
          maxLength={80}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          error={errors.title}
        />
        <TextAreaField
          label="Rules"
          placeholder="Where, how, what counts. e.g. Roll away clean, one continuous clip."
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          error={errors.description}
        />

        <div className={styles.times}>
          <TextField
            label="Starts"
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            disabled={startLocked}
            hint={startLocked ? 'Already started, so this can’t change.' : undefined}
            error={errors.startsAt}
          />
          <TextField
            label="Deadline"
            type="datetime-local"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            error={errors.deadline}
          />
        </div>
        <p className={styles.tz}>
          Times are in your time zone ({localTimeZone()}). Everyone sees them converted to theirs.
          {fromLocalInputValue(deadline) && <> Deadline: {formatDateTime(fromLocalInputValue(deadline)!)}.</>}
        </p>

        {formError && <FormMessage>{formError}</FormMessage>}

        {progress ? (
          <UploadProgress sent={progress.sent} total={progress.total} onPause={pause} />
        ) : (
        <div className={styles.actions}>
          {challenge ? (
            <Button type="submit" size="lg" block disabled={pending !== null}>
              {pending ? 'Saving…' : 'Save changes'}
            </Button>
          ) : (
            <>
              <Button type="button" size="lg" block disabled={pending !== null} onClick={() => void submit('publish')}>
                {pending === 'publish' ? 'Publishing…' : 'Publish now'}
              </Button>
              <Button type="submit" variant="ghost" size="lg" block disabled={pending !== null}>
                {pending === 'draft' ? 'Saving…' : 'Save as draft'}
              </Button>
            </>
          )}
          <Link className={styles.cancelLink} to={savedId ? `/challenges/${savedId}` : '/'}>
            Never mind
          </Link>
        </div>
        )}
      </form>
    </>
  )
}
