import type { ReactNode } from 'react'
import styles from './Stamp.module.css'

type StampProps = {
  children: ReactNode
  tone?: 'lime' | 'muted' | 'danger'
  /** Filled background instead of an outline — for the strongest statuses. */
  solid?: boolean
  /** Slightly rotated, like a sticker slapped on. */
  tilted?: boolean
}

/** Small uppercase label — status tags, week numbers, "PUFF" marks. */
export function Stamp({ children, tone = 'lime', solid = false, tilted = false }: StampProps) {
  const cls = [styles.stamp, styles[tone], solid && styles.solid, tilted && styles.tilted]
    .filter(Boolean)
    .join(' ')
  return <span className={cls}>{children}</span>
}
