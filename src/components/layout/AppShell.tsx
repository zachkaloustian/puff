import { useLayoutEffect, useRef } from 'react'
import { Outlet, useLocation, useNavigation } from 'react-router'
import { OfflineBanner } from './OfflineBanner'
import { NavBar } from './NavBar'
import { TopBar } from './TopBar'
import styles from './AppShell.module.css'

// Scroll position per history entry, so Back returns to where you were.
const scrollPositions = new Map<string, number>()

/**
 * Persistent frame around every page. The frame itself never moves: the top bar
 * and bottom tabs stay put and only the page content between them scrolls.
 * (Scrolling the whole document lets iOS Safari bounce the bars around and
 * show content under the tab bar while its own toolbars resize.)
 */
export function AppShell() {
  // A screen's code is still downloading (slow connections): show a thin bar.
  const loading = useNavigation().state === 'loading'
  const location = useLocation()
  const main = useRef<HTMLElement>(null)

  // New page → top; Back/Forward → where you left it.
  useLayoutEffect(() => {
    const el = main.current
    if (!el) return
    el.scrollTop = scrollPositions.get(location.key) ?? 0
    const save = () => scrollPositions.set(location.key, el.scrollTop)
    el.addEventListener('scroll', save, { passive: true })
    return () => el.removeEventListener('scroll', save)
  }, [location.key])

  return (
    <div className={styles.shell}>
      {loading && <div className={styles.progress} role="progressbar" aria-label="Loading" />}
      <TopBar />
      <OfflineBanner />
      <main ref={main} className={styles.main} data-scroll-root>
        <div className={styles.content}>
          <Outlet />
        </div>
      </main>
      <NavBar variant="tabs" />
    </div>
  )
}
