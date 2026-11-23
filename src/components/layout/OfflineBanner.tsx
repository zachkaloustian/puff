import { useSyncExternalStore } from 'react'
import styles from './OfflineBanner.module.css'

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

/** Thin notice under the top bar while the device has no connection. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine)
  if (online) return null
  return (
    <p className={styles.banner} role="status">
      You’re offline. Changes won’t save until you reconnect.
    </p>
  )
}
