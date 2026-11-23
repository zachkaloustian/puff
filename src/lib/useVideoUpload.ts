import { useCallback, useEffect, useRef, useState } from 'react'
import { startVideoUpload, UploadPausedError, uploadErrorMessage, type VideoUpload } from '../data/submissions'
import { MAX_VIDEO_BYTES, formatBytes } from './video'

export type UploadResult = { ok: true } | { ok: false; message: string }

/**
 * Runs one resumable video upload at a time with progress, pause, a screen
 * wake lock (best effort, keeps iPhones from sleeping), and a leave-page warning.
 */
export function useVideoUpload() {
  const handleRef = useRef<VideoUpload | null>(null)
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null)
  const uploading = progress !== null

  useEffect(() => {
    if (!uploading) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [uploading])

  // Stop a running upload if the screen using it goes away.
  useEffect(() => () => handleRef.current?.pause(), [])

  const upload = useCallback(async (file: File, path: string, contentType: string): Promise<UploadResult> => {
    setProgress({ sent: 0, total: file.size })

    let wakeLock: WakeLockSentinel | null = null
    try {
      wakeLock = (await navigator.wakeLock?.request('screen')) ?? null
    } catch {
      // Not supported or not allowed — the upload still works.
    }

    try {
      const handle = await startVideoUpload({
        file,
        path,
        contentType,
        onProgress: (sent, total) => setProgress({ sent, total }),
      })
      handleRef.current = handle
      await handle.done
      return { ok: true }
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof UploadPausedError
            ? 'Upload paused. Tap retry to pick up where it stopped.'
            : uploadErrorMessage(err, formatBytes(MAX_VIDEO_BYTES)),
      }
    } finally {
      handleRef.current = null
      setProgress(null)
      void wakeLock?.release().catch(() => {})
    }
  }, [])

  const pause = useCallback(() => handleRef.current?.pause(), [])

  return { upload, pause, uploading, progress }
}
