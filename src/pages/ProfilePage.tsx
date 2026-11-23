import { useCallback, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/authContext'
import { ProfilePhoto } from '../components/profile/ProfilePhoto'
import { StatsGrid } from '../components/stats/StatsGrid'
import { Button, ButtonLink } from '../components/ui/Button'
import { FormMessage } from '../components/ui/FormMessage'
import { SectionLabel } from '../components/ui/SectionLabel'
import { Stamp } from '../components/ui/Stamp'
import { TextField } from '../components/ui/TextField'
import { useActiveCrew, useCrew } from '../crew/crewContext'
import { signOut } from '../data/auth'
import { updateProfile } from '../data/profiles'
import { fetchCrewStats } from '../data/stats'
import { friendlyError } from '../lib/errors'
import { useAsyncData } from '../lib/useAsyncData'
import { USERNAME_RULES, normalizeUsername, validateDisplayName, validateUsername } from '../lib/validation'
import type { Profile } from '../types/database'
import styles from './ProfilePage.module.css'

export function ProfilePage() {
  const { user, profile } = useAuth()
  const { crews } = useCrew()

  // <RequireAuth> only renders this page once the profile has loaded.
  if (!user || !profile) return null

  const since = new Date(profile.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })

  return (
    <>
      <header className={styles.header}>
        <ProfilePhoto profile={profile} />
        <div className={styles.identity}>
          <h1 className={styles.name}>{profile.display_name}</h1>
          <p className={styles.meta}>
            @{profile.username} · since {since}
          </p>
        </div>
      </header>

      <ProfileStats userId={user.id} />

      <SectionLabel>Your crews</SectionLabel>
      <ul className={styles.crews}>
        {crews?.map((crew) => (
          <li key={crew.id} className={styles.crew}>
            <span className={styles.crewName}>{crew.name}</span>
            <Stamp tone={crew.role === 'admin' ? 'lime' : 'muted'}>{crew.role}</Stamp>
          </li>
        ))}
      </ul>

      <SectionLabel>Edit profile</SectionLabel>
      {/* Remount when the saved profile changes so the form starts from fresh values. */}
      <ProfileForm key={profile.updated_at} profile={profile} />

      <SectionLabel>Account</SectionLabel>
      <p className={styles.email}>
        Signed in as <strong>{user.email}</strong>
      </p>
      <Button variant="ghost" block onClick={() => void signOut()}>
        Sign out
      </Button>
    </>
  )
}

function ProfileStats({ userId }: { userId: string }) {
  const crew = useActiveCrew()
  const load = useCallback(() => fetchCrewStats(crew.id), [crew.id])
  const stats = useAsyncData(load)
  const mine = stats.data?.find((s) => s.userId === userId)

  return (
    <>
      <StatsGrid stats={mine} />
      <p className={styles.caption}>
        {stats.error ? (
          <>
            {friendlyError(stats.error)}{' '}
            <button type="button" className={styles.retry} onClick={stats.reload}>
              Try again
            </button>
          </>
        ) : (
          `In ${crew.name}`
        )}
      </p>
      <ButtonLink to={`/crew/members/${userId}`} variant="ghost" block>
        Your challenge history
      </ButtonLink>
    </>
  )
}

function ProfileForm({ profile }: { profile: Profile }) {
  const { refreshProfile } = useAuth()
  const [displayName, setDisplayName] = useState(profile.display_name)
  const [username, setUsername] = useState(profile.username)
  const [errors, setErrors] = useState<{ displayName?: string; username?: string }>({})
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const [saving, setSaving] = useState(false)

  const changed =
    displayName.trim() !== profile.display_name || normalizeUsername(username) !== profile.username

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(null)
    const next = {
      displayName: validateDisplayName(displayName) ?? undefined,
      username: validateUsername(username) ?? undefined,
    }
    setErrors(next)
    if (next.displayName || next.username) return

    setSaving(true)
    try {
      await updateProfile(profile.id, { username, display_name: displayName })
      // The new profile has a new updated_at, which remounts this form with saved values.
      await refreshProfile()
    } catch (err) {
      setMessage({ tone: 'error', text: friendlyError(err) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <TextField
        label="Display name"
        maxLength={40}
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
        error={errors.displayName}
      />
      <TextField
        label="Username"
        prefix="@"
        hint={USERNAME_RULES}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={20}
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        error={errors.username}
      />
      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
      <Button type="submit" disabled={!changed || saving}>
        {saving ? 'Saving…' : 'Save changes'}
      </Button>
    </form>
  )
}
