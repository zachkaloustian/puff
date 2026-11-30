import type { ReactNode } from 'react'
import type { Participant } from '../../data/challenges'
import { formatShortDateTime } from '../../lib/time'
import { MemberRow } from '../crew/MemberRow'
import { SectionLabel } from '../ui/SectionLabel'
import { SegmentedProgress } from '../ui/SegmentedProgress'
import { StatusTag } from './StatusTag'
import styles from './CrewProgress.module.css'

type CrewProgressProps = {
  participants: Participant[]
  currentUserId: string | undefined
  /** userId → when their clip was submitted. */
  clipTimes?: Map<string, string>
  /** Extra control at the end of a row, e.g. an admin's "Mark completed". */
  renderAction?: (participant: Participant) => ReactNode
  /** Where tapping a (current) member opens. */
  memberLink?: (userId: string) => string
}

const ORDER = { completed: 0, pending: 1, puffed: 2, exempt: 3 } as const

/** Everyone in the challenge and where they stand. */
export function CrewProgress({ participants, currentUserId, clipTimes, renderAction, memberLink }: CrewProgressProps) {
  // You first, then completed, pending, puffed, exempt.
  const rows = [...participants].sort((a, b) => {
    if (a.userId === currentUserId) return -1
    if (b.userId === currentUserId) return 1
    return ORDER[a.status] - ORDER[b.status] || (a.displayName ?? '').localeCompare(b.displayName ?? '')
  })
  const completed = participants.filter((p) => p.status === 'completed').length

  return (
    <section aria-label="Crew progress">
      <SectionLabel aside={`${completed}/${participants.length} completed`}>Crew progress</SectionLabel>
      <SegmentedProgress
        done={completed}
        total={participants.length}
        label={`${completed} of ${participants.length} skaters completed it`}
      />
      <ul className={styles.list}>
        {rows.map((p) => (
          <MemberRow
            key={p.userId}
            to={p.displayName && memberLink ? memberLink(p.userId) : undefined}
            name={p.displayName ?? 'Former member'}
            handle={p.username ?? ''}
            avatarPath={p.avatarPath}
            isYou={p.userId === currentUserId}
            meta={
              p.adminOverride
                ? 'Set by an admin · see Corrections'
                : p.joinedLate && (p.status === 'pending' || p.status === 'exempt')
                ? 'Joined late · no Puff if missed'
                : p.completedAt
                ? `Landed ${formatShortDateTime(p.completedAt)}`
                : clipTimes?.has(p.userId)
                  ? `Clip in · ${formatShortDateTime(clipTimes.get(p.userId)!)}`
                  : p.username
                  ? `@${p.username}`
                  : 'Left the crew'
            }
            trailing={<StatusTag status={p.status} />}
          >
            {renderAction?.(p)}
          </MemberRow>
        ))}
      </ul>
    </section>
  )
}
