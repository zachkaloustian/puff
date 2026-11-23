import type { ReactNode } from 'react'
import styles from './FormMessage.module.css'

type FormMessageProps = {
  tone?: 'error' | 'success'
  children: ReactNode
}

/** Inline result of a form submit or action. Announced to screen readers. */
export function FormMessage({ tone = 'error', children }: FormMessageProps) {
  return (
    <p className={`${styles.message} ${styles[tone]}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  )
}
