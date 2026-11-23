import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { MAX_VIDEO_BYTES, checkVideoFile, formatBytes, formatDuration, videoTypeOf } from '../../lib/video'
import { IconVideo } from '../icons/icons'
import { Button } from '../ui/Button'
import { VideoPlayer } from './VideoPlayer'
import styles from './VideoPicker.module.css'

export type PickedVideo = {
  file: File
  /** Local object URL for the preview. */
  previewUrl: string
  ext: string
  contentType: string
}

type VideoPickerProps = {
  label: string
  /** Text on the empty-state button, e.g. "Upload video of the trick". */
  chooseLabel: string
  hint?: ReactNode
  value: PickedVideo | null
  onChange: (video: PickedVideo | null) => void
  /** An already-stored video to show until a new one is picked. url undefined = still loading. */
  current?: { url: string | null | undefined; onReload?: () => void }
  disabled?: boolean
  error?: string | null
}

/**
 * Picks a video from the camera roll (iPhone shows Photo Library / Take Video /
 * Choose File), validates it, and previews it before anything is uploaded.
 */
export function VideoPicker({ label, chooseLabel, hint, value, onChange, current, disabled, error }: VideoPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const labelId = useId()
  const [pickError, setPickError] = useState<string | null>(null)
  const [duration, setDuration] = useState<number | null>(null)

  // Free the preview's memory when it's replaced or the picker goes away.
  const previewUrl = value?.previewUrl
  useEffect(() => {
    if (!previewUrl) return
    return () => URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  function choose() {
    setPickError(null)
    inputRef.current?.click()
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // allow picking the same file again
    if (!file) return
    const problem = checkVideoFile(file)
    if (problem) {
      setPickError(problem)
      return
    }
    const type = videoTypeOf(file)!
    setDuration(null)
    onChange({ file, previewUrl: URL.createObjectURL(file), ext: type.ext, contentType: type.contentType })
  }

  const message = pickError ?? error

  return (
    <div className={styles.picker} role="group" aria-labelledby={labelId}>
      <p id={labelId} className={styles.label}>
        {label}
      </p>
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleFile}
      />

      {value ? (
        <>
          <video
            className={styles.preview}
            src={value.previewUrl}
            controls
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          />
          <p className={styles.meta}>
            {formatBytes(value.file.size)}
            {duration !== null && ` · ${formatDuration(duration)}`} · not uploaded yet
          </p>
          <div className={styles.row}>
            <Button variant="ghost" onClick={choose} disabled={disabled}>
              Choose another
            </Button>
            <Button variant="ghost" onClick={() => onChange(null)} disabled={disabled}>
              {current ? 'Keep current' : 'Remove'}
            </Button>
          </div>
        </>
      ) : current ? (
        <>
          {current.url === undefined ? (
            <p className={styles.meta}>Loading current video…</p>
          ) : (
            <VideoPlayer url={current.url} onReload={current.onReload} />
          )}
          <Button variant="ghost" block onClick={choose} disabled={disabled}>
            <IconVideo />
            Replace video
          </Button>
        </>
      ) : (
        <button
          type="button"
          className={`${styles.drop} ${error ? styles.dropInvalid : ''}`}
          onClick={choose}
          disabled={disabled}
        >
          <IconVideo className={styles.dropIcon} />
          <span className={styles.dropTitle}>{chooseLabel}</span>
          <span className={styles.dropHint}>From your camera roll · up to {formatBytes(MAX_VIDEO_BYTES)}</span>
        </button>
      )}

      {message ? <p className={styles.error}>{message}</p> : hint && <p className={styles.hint}>{hint}</p>}
    </div>
  )
}
