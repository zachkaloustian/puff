import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Avatar } from '../ui/Avatar'
import styles from './MemberRow.module.css'

type MemberRowProps = {
  name: string
  handle: string
  avatarPath?: string | null
  isYou?: boolean
  /** Small line under the name. Defaults to the @handle. */
  meta?: ReactNode
  /** Right-hand slot: a status tag, a stat, etc. */
  trailing?: ReactNode
  /** Left-hand slot before the avatar, e.g. a rank number. */
  leading?: ReactNode
  /** Makes the whole row open this page (buttons in `trailing`/`children` still work). */
  to?: string
  /** Full-width content under the row, e.g. expanded admin actions. */
  children?: ReactNode
}

/** One skater in a list. Flat row with a divider — no card chrome. */
export function MemberRow({ name, handle, avatarPath, isYou = false, meta, trailing, leading, to, children }: MemberRowProps) {
  return (
    <li className={`${styles.row} ${leading ? styles.withLeading : ''} ${to ? styles.linked : ''}`}>
      {leading && <span className={styles.leading}>{leading}</span>}
      <Avatar name={name} path={avatarPath} highlight={isYou} />
      <div className={styles.body}>
        <p className={styles.name}>
          {to ? (
            <Link to={to} className={`${styles.nameText} ${styles.link}`}>
              {name}
            </Link>
          ) : (
            <span className={styles.nameText}>{name}</span>
          )}
          {isYou && <span className={styles.you}>You</span>}
        </p>
        <p className={styles.meta}>{meta ?? `@${handle}`}</p>
      </div>
      {trailing && <div className={styles.trailing}>{trailing}</div>}
      {children && <div className={styles.extra}>{children}</div>}
    </li>
  )
}
