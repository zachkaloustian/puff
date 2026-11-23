import type { StatusChange } from '../../data/challenges'
import { formatShortDateTime } from '../../lib/time'
import type { ParticipantStatus } from '../../types/database'
import { SectionLabel } from '../ui/SectionLabel'
import styles from './StatusHistory.module.css'

const WORD: Record<ParticipantStatus, string> = {
  pending: 'Pending',
  completed: 'Completed',
  puffed: 'Puffed',
  exempt: 'Excused',
}

type StatusHistoryProps = {
  entries: StatusChange[]
  /** Display name for a user id (null id = the system). */
  nameOf: (userId: string | null) => string | null
}

/** Admin corrections, newest first. Visible to the whole crew. */
export function StatusHistory({ entries, nameOf }: StatusHistoryProps) {
  return (
    <section aria-label="Corrections">
      <SectionLabel aside={entries.length}>Corrections</SectionLabel>
      <ol className={styles.list}>
        {entries.map((e) => (
          <li key={e.id} className={styles.entry}>
            <p className={styles.line}>
              <strong>{nameOf(e.changedBy) ?? 'System'}</strong> changed <strong>{nameOf(e.userId)}</strong>
              {e.from ? ` from ${WORD[e.from]}` : ''} to <strong>{WORD[e.to]}</strong>
            </p>
            {e.reason && <p className={styles.reason}>“{e.reason}”</p>}
            <p className={styles.time}>{formatShortDateTime(e.at)}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
