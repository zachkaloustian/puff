import { useEffect, useRef, useState } from 'react'
import styles from './VideoPlayer.module.css'

type VideoPlayerProps = {
  /** Signed URL, or null if it couldn't be signed. */
  url: string | null
  /** Re-fetch signed URLs, e.g. after one expired. */
  onReload?: () => void
  /** The file was removed by the automatic cleanup: show a note instead of a player. */
  expired?: boolean
}

// Only one clip plays at a time: starting one pauses the others (saves data and battery).
let playing: HTMLVideoElement | null = null
function claimPlayback(video: HTMLVideoElement) {
  if (playing && playing !== video && !playing.paused) playing.pause()
  playing = video
}

/** True once the element has come within ~one screen of the viewport. */
function useNearViewport<T extends Element>() {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (near || !el) return
    // Measure against the scrolling page area, so the margin below loads clips a screen early.
    const root = el.closest('[data-scroll-root]')
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true)
          observer.disconnect()
        }
      },
      { root, rootMargin: '100% 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [near])
  return [ref, near] as const
}

/**
 * Inline player for a stored clip, with a fallback when it can't play.
 * Clips further down a feed don't touch the network until you scroll near them.
 */
export function VideoPlayer({ url, onReload, expired = false }: VideoPlayerProps) {
  const [failed, setFailed] = useState(false)
  const [ref, near] = useNearViewport<HTMLDivElement>()

  if (expired) {
    return (
      <div className={styles.fallback}>
        <p>Clip expired. Videos are kept for 4 weeks after a challenge ends to save space. The result still counts.</p>
      </div>
    )
  }

  if (!url || failed) {
    return (
      <div className={styles.fallback}>
        <p>This clip won’t play here. The link may have expired, or this browser can’t play the format.</p>
        <div className={styles.actions}>
          {onReload && (
            <button type="button" onClick={onReload}>
              Reload
            </button>
          )}
          {url && (
            <a href={url} target="_blank" rel="noreferrer">
              Open video
            </a>
          )}
        </div>
      </div>
    )
  }

  if (!near) return <div ref={ref} className={styles.placeholder} aria-label="Video" />

  // #t=0.001 makes iOS Safari render the first frame instead of a black box.
  // preload="metadata" fetches only enough to show that frame and the length.
  return (
    <video
      className={styles.video}
      src={`${url}#t=0.001`}
      controls
      playsInline
      preload="metadata"
      onPlay={(e) => claimPlayback(e.currentTarget)}
      onError={() => setFailed(true)}
    />
  )
}
