import { useEffect, useState } from 'react'
import { cachedAvatarUrl, signAvatarUrl } from '../../data/avatars'
import styles from './Avatar.module.css'

type AvatarProps = {
  name: string
  /** Profile picture path in Storage. Without one (or while it loads) initials show. */
  path?: string | null
  size?: 'md' | 'xl'
  /** Lime ring — marks the signed-in skater. */
  highlight?: boolean
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

/** Signed URL for a private profile picture, shared across every avatar on screen. */
function useAvatarUrl(path: string | null | undefined): string | null {
  const [loaded, setLoaded] = useState<{ path: string; url: string | null } | null>(null)

  useEffect(() => {
    if (!path || cachedAvatarUrl(path) !== undefined) return
    let cancelled = false
    signAvatarUrl(path).then((url) => !cancelled && setLoaded({ path, url }))
    return () => {
      cancelled = true
    }
  }, [path])

  if (!path) return null
  const cached = cachedAvatarUrl(path)
  if (cached !== undefined) return cached
  return loaded?.path === path ? loaded.url : null
}

export function Avatar({ name, path, size = 'md', highlight = false }: AvatarProps) {
  const url = useAvatarUrl(path)
  const [failed, setFailed] = useState<string | null>(null)
  const cls = [styles.avatar, styles[size], highlight && styles.highlight].filter(Boolean).join(' ')

  return (
    <span className={cls} aria-hidden="true">
      {url && failed !== url ? (
        <img
          className={styles.photo}
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(url)}
        />
      ) : (
        initials(name)
      )}
    </span>
  )
}
