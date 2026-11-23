import { NavLink } from 'react-router'
import { NAV_ITEMS } from './navItems'
import styles from './NavBar.module.css'

type NavBarProps = {
  /** `tabs`: fixed bottom tab bar (phones). `inline`: horizontal links in the top bar (desktop). */
  variant: 'tabs' | 'inline'
}

export function NavBar({ variant }: NavBarProps) {
  return (
    <nav className={`${styles.nav} ${styles[variant]}`} aria-label="Main">
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
        >
          {variant === 'tabs' && <Icon className={styles.icon} />}
          <span className={styles.label}>{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}
