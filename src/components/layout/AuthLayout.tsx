import { Outlet } from 'react-router'
import { Wordmark } from '../brand/Wordmark'
import styles from './AuthLayout.module.css'

/** Frame for screens outside the main app: sign in, sign up, crew setup. No tab bar. */
export function AuthLayout() {
  return (
    <div className={styles.layout}>
      <header className={styles.header}>
        <Wordmark />
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  )
}
