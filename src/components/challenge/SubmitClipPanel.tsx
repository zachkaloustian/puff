import { useState } from 'react'
import { deleteUnusedVideo, newVideoPath, submitVideo, type Submission } from '../../data/submissions'
import { friendlyError } from '../../lib/errors'
import { formatShortDateTime } from '../../lib/time'
import { useVideoUpload } from '../../lib/useVideoUpload'
import { CAPTION_MAX } from '../../lib/video'
import type { Challenge } from '../../types/database'
import { IconVideo } from '../icons/icons'
import { Button } from '../ui/Button'
import { FormMessage } from '../ui/FormMessage'
import { TextAreaField } from '../ui/TextAreaField'
import { UploadProgress } from '../video/UploadProgress'
import { VideoPicker, type PickedVideo } from '../video/VideoPicker'
import styles from './SubmitClipPanel.module.css'

type SubmitClipPanelProps = {
  challenge: Pick<Challenge, 'id' | 'crew_id'>
  userId: string
  /** The member's current clip, if they already submitted one. */
  existing: Submission | undefined
  onSubmitted: () => void
}

/** Pick → preview → caption → upload with progress. Replacing works the same way. */
export function SubmitClipPanel({ challenge, userId, existing, onSubmitted }: SubmitClipPanelProps) {
  const { upload, pause, uploading, progress } = useVideoUpload()
  const [replacing, setReplacing] = useState(false)
  const [picked, setPicked] = useState<PickedVideo | null>(null)
  // Fixed per picked file so a retry resumes the same upload.
  const [path, setPath] = useState<string | null>(null)
  const [caption, setCaption] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  function pick(video: PickedVideo | null) {
    setPicked(video)
    setPath(video ? newVideoPath(challenge.crew_id, challenge.id, userId, video.ext) : null)
    setError(null)
    setSuccess(null)
  }

  function reset() {
    pick(null)
    setCaption('')
    setReplacing(false)
  }

  async function send() {
    if (!picked || !path) return
    setError(null)

    const result = await upload(picked.file, path, picked.contentType)
    if (!result.ok) {
      setError(result.message)
      return
    }

    setSaving(true)
    try {
      const replaced = await submitVideo(challenge.id, path, caption)
      if (replaced) void deleteUnusedVideo(replaced).catch(() => {})
    } catch (err) {
      // Stored but not recorded — remove it so it doesn't linger, and start fresh next time.
      void deleteUnusedVideo(path).catch(() => {})
      setPath(newVideoPath(challenge.crew_id, challenge.id, userId, picked.ext))
      setError(friendlyError(err))
      return
    } finally {
      setSaving(false)
    }

    const wasReplace = Boolean(existing)
    reset()
    setSuccess(
      wasReplace
        ? 'Clip replaced. The crew can watch it now.'
        : 'Clip in — you’re COMPLETED for this challenge. The crew can watch it now.',
    )
    onSubmitted()
  }

  // Already submitted and not replacing: show that it's in.
  if (existing && !replacing && !picked) {
    return (
      <div className={styles.panel}>
        <div className={styles.existing}>
          <p className={styles.existingTitle}>Your clip is in</p>
          <p className={styles.meta}>
            Submitted {formatShortDateTime(existing.submittedAt)} · you can replace it until the deadline.
          </p>
          <Button variant="ghost" block onClick={() => setReplacing(true)}>
            <IconVideo />
            Replace clip
          </Button>
        </div>
        {success && <FormMessage tone="success">{success}</FormMessage>}
      </div>
    )
  }

  const busy = uploading || saving

  return (
    <div className={styles.panel}>
      <VideoPicker
        label={existing ? 'Replacement clip' : 'Your clip'}
        chooseLabel={existing ? 'Choose the new clip' : 'Submit your clip'}
        hint="One clip. Full make, no cuts."
        value={picked}
        onChange={pick}
        disabled={busy}
      />

      {picked && (
        <>
          <TextAreaField
            label="Caption (optional)"
            placeholder="Third try, finally rolled away clean"
            maxLength={CAPTION_MAX}
            rows={2}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            hint={`${caption.length}/${CAPTION_MAX}`}
            disabled={busy}
          />

          {progress && <UploadProgress sent={progress.sent} total={progress.total} onPause={pause} />}
          {saving && <p className={styles.meta}>Saving…</p>}
          {error && <FormMessage>{error}</FormMessage>}

          {!busy && (
            <Button size="lg" block onClick={() => void send()}>
              {error ? 'Retry upload' : existing ? 'Upload replacement' : 'Upload clip'}
            </Button>
          )}
        </>
      )}

      {(replacing || picked) && !busy && (
        <button type="button" className={styles.cancel} onClick={reset}>
          Cancel
        </button>
      )}
      {success && <FormMessage tone="success">{success}</FormMessage>}
    </div>
  )
}
