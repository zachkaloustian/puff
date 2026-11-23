import { Outlet, ScrollRestoration, useNavigation } from 'react-router'
import { OfflineBanner } from './OfflineBanner'
import { NavBar } from './NavBar'
import { TopBar } from './TopBar'
import styles from './AppShell.module.css'

/** Persistent frame around every page: top bar, page content, bottom tabs. */
export function AppShell() {
  // A screen's code is still downloading (slow connections): show a thin bar.
  const loading = useNavigation().state === 'loading'

  return (
    <div className={styles.shell}>
      {loading && <div className={styles.progress} role="progressbar" aria-label="Loading" />}
      <TopBar />
      <OfflineBanner />
      <main className={styles.main}>
        <div className={styles.content}>
          <Outlet />
        </div>
      </main>
      <NavBar variant="tabs" />
      <ScrollRestoration />
    </div>
  )
}
