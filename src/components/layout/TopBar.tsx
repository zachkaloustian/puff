import { Link } from 'react-router'
import { getIsoWeek } from '../../lib/week'
import { Wordmark } from '../brand/Wordmark'
import { Stamp } from '../ui/Stamp'
import { NavBar } from './NavBar'
import styles from './TopBar.module.css'

export function TopBar() {
  const { week } = getIsoWeek()

  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link to="/" aria-label="Puff home">
          <Wordmark />
        </Link>
        <NavBar variant="inline" />
        <Stamp tone="muted">Wk {String(week).padStart(2, '0')}</Stamp>
      </div>
    </header>
  )
}
