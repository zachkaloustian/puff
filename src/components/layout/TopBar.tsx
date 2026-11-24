import { Link } from 'react-router'
import { useCrew } from '../../crew/crewContext'
import { Wordmark } from '../brand/Wordmark'
import { NavBar } from './NavBar'
import styles from './TopBar.module.css'

export function TopBar() {
  const { activeCrew } = useCrew()

  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link to="/" aria-label="Puff home">
          <Wordmark />
        </Link>
        <NavBar variant="inline" />
        {activeCrew && (
          <Link to="/crew" className={styles.crew} title={activeCrew.name} aria-label={`Your crew: ${activeCrew.name}`}>
            {activeCrew.name}
          </Link>
        )}
      </div>
    </header>
  )
}
