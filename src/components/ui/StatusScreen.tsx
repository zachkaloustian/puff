import type { ReactNode } from 'react'
import { Wordmark } from '../brand/Wordmark'
import styles from './StatusScreen.module.css'

type StatusScreenProps = {
  title?: ReactNode
  children?: ReactNode
  action?: ReactNode
}

/** Full-screen state for app-level loading, errors, and setup problems. */
export function StatusScreen({ title, children, action }: StatusScreenProps) {
  return (
    <div className={styles.screen}>
      <Wordmark />
      {title && <h1 className={styles.title}>{title}</h1>}
      {children && <div className={styles.body}>{children}</div>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  )
}
