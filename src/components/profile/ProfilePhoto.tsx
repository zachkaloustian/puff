import { useRef, useState, type ChangeEvent } from 'react'
import { useAuth } from '../../auth/authContext'
import { removeAvatar, uploadAvatar } from '../../data/avatars'
import { friendlyError } from '../../lib/errors'
import { prepareAvatar } from '../../lib/image'
import type { Profile } from '../../types/database'
import { Avatar } from '../ui/Avatar'
import { FormMessage } from '../ui/FormMessage'
import styles from './ProfilePhoto.module.css'

type Busy = 'uploading' | 'removing' | null

/** Your avatar with Change / Remove photo. Pictures are cropped square and shrunk before upload. */
export function ProfilePhoto({ profile }: { profile: Profile }) {
  const { refreshProfile } = useAuth()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const hasPhoto = Boolean(profile.avatar_path)

  async function run(kind: Exclude<Busy, null>, action: () => Promise<unknown>) {
    setBusy(kind)
    setError(null)
    try {
      await action()
      await refreshProfile()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(null)
    }
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // picking the same photo again still fires
    if (!file) return
    void run('uploading', async () => uploadAvatar(profile.id, await prepareAvatar(file)))
  }

  const remove = () =>
    window.confirm('Remove your profile picture? Your initials will show instead.') && void run('removing', removeAvatar)

  return (
    <div className={styles.photo}>
      <button
        type="button"
        className={styles.avatarButton}
        onClick={() => input.current?.click()}
        disabled={busy !== null}
        aria-label={hasPhoto ? 'Change profile picture' : 'Add a profile picture'}
      >
        <Avatar name={profile.display_name} path={profile.avatar_path} size="xl" highlight />
        <span className={styles.badge} aria-hidden="true">
          {busy === 'uploading' ? '…' : '+'}
        </span>
      </button>
      <input ref={input} type="file" accept="image/*" className={styles.input} onChange={onPick} tabIndex={-1} />

      <div className={styles.actions}>
        <button type="button" className={styles.link} onClick={() => input.current?.click()} disabled={busy !== null}>
          {busy === 'uploading' ? 'Uploading…' : hasPhoto ? 'Change photo' : 'Add photo'}
        </button>
        {hasPhoto && (
          <button type="button" className={`${styles.link} ${styles.muted}`} onClick={() => void remove()} disabled={busy !== null}>
            {busy === 'removing' ? 'Removing…' : 'Remove'}
          </button>
        )}
      </div>
      {error && <FormMessage>{error}</FormMessage>}
    </div>
  )
}
