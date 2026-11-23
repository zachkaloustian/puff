import type { ReactNode } from 'react'
import styles from './SectionLabel.module.css'

type SectionLabelProps = {
  children: ReactNode
  /** Optional right-aligned detail, e.g. "3/6 landed". */
  aside?: ReactNode
}

/** Small mono heading with a rule line, used to split a page into sections. */
export function SectionLabel({ children, aside }: SectionLabelProps) {
  return (
    <div className={styles.row}>
      <h2 className={styles.label}>{children}</h2>
      <span className={styles.rule} aria-hidden="true" />
      {aside && <span className={styles.aside}>{aside}</span>}
    </div>
  )
}
