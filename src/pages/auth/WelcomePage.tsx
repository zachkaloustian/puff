import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../../auth/authContext'
import { Button, ButtonLink } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { useCrew } from '../../crew/crewContext'
import { signOut } from '../../data/auth'
import { createCrew, joinCrew } from '../../data/crews'
import { friendlyError } from '../../lib/errors'
import { normalizeInviteCode, validateCrewName } from '../../lib/validation'
import styles from './AuthForm.module.css'

/** Crew setup: join with an invite code or start a new private crew. */
export function WelcomePage() {
  const { profile } = useAuth()
  const { crews, setActiveCrewId, refreshCrews } = useCrew()
  const navigate = useNavigate()

  const [code, setCode] = useState('')
  const [crewName, setCrewName] = useState('')
  const [pending, setPending] = useState<'join' | 'create' | null>(null)
  const [joinError, setJoinError] = useState<string | null>(null)
  const [createError, setCreateError] = useState<string | null>(null)

  const hasCrew = (crews?.length ?? 0) > 0

  async function enterCrew(crewId: string) {
    setActiveCrewId(crewId)
    await refreshCrews()
    navigate('/crew', { replace: true })
  }

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setJoinError(null)
    if (normalizeInviteCode(code).length !== 8) {
      setJoinError('Invite codes are 8 characters.')
      return
    }
    setPending('join')
    try {
      await enterCrew(await joinCrew(code))
    } catch (err) {
      setJoinError(friendlyError(err))
    } finally {
      setPending(null)
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreateError(null)
    const invalid = validateCrewName(crewName)
    if (invalid) {
      setCreateError(invalid)
      return
    }
    setPending('create')
    try {
      await enterCrew(await createCrew(crewName))
    } catch (err) {
      setCreateError(friendlyError(err))
    } finally {
      setPending(null)
    }
  }

  return (
    <>
      <p className={styles.kicker}>{profile ? `Yo, ${profile.display_name}` : 'Crew up'}</p>
      <h1 className={styles.title}>{hasCrew ? 'Another crew?' : 'Find your crew.'}</h1>
      <p className={styles.subtitle}>Crews are private. Only members can see who’s in and what’s going on.</p>

      <h2 className={styles.sectionTitle}>Got a code?</h2>
      <p className={styles.subtitle}>Ask whoever runs your crew for the invite code.</p>
      <form className={styles.form} onSubmit={handleJoin} noValidate>
        <TextField
          label="Invite code"
          placeholder="ABCD 2345"
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          maxLength={11}
          className={styles.codeField}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          error={joinError}
        />
        <Button type="submit" size="lg" block disabled={pending !== null || !code.trim()}>
          {pending === 'join' ? 'Joining…' : 'Join crew'}
        </Button>
      </form>

      <p className={styles.divider}>or</p>

      <h2 className={styles.sectionTitle}>Start a crew</h2>
      <p className={styles.subtitle}>You’ll be the admin and get an invite code to share.</p>
      <form className={styles.form} onSubmit={handleCreate} noValidate>
        <TextField
          label="Crew name"
          placeholder="e.g. Courthouse Rats"
          maxLength={40}
          value={crewName}
          onChange={(e) => setCrewName(e.target.value)}
          error={createError}
        />
        <Button type="submit" variant="ghost" size="lg" block disabled={pending !== null || !crewName.trim()}>
          {pending === 'create' ? 'Creating…' : 'Create crew'}
        </Button>
      </form>

      <p className={styles.footer}>
        {hasCrew ? (
          <ButtonLink to="/crew" variant="ghost" block>
            Back to your crew
          </ButtonLink>
        ) : (
          <>
            Wrong account?{' '}
            <button type="button" className={styles.textLink} onClick={() => void signOut()}>
              Sign out
            </button>
          </>
        )}
      </p>
    </>
  )
}
