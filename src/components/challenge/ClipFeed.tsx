import { toggleReaction, type Reaction } from '../../data/reactions'
import type { Submission } from '../../data/submissions'
import { formatShortDateTime } from '../../lib/time'
import { Avatar } from '../ui/Avatar'
import { SectionLabel } from '../ui/SectionLabel'
import { VideoPlayer } from '../video/VideoPlayer'
import { ReactionBar } from './ReactionBar'
import styles from './ClipFeed.module.css'

type ClipFeedProps = {
  submissions: Submission[]
  currentUserId: string | undefined
  /** Re-fetch (and re-sign) the clips, e.g. after a playback link expired. */
  onReload: () => void
  emptyText: string
  /** Reactions by submission id. Undefined while loading (or if they failed): no bar shown. */
  reactions?: Map<string, Reaction[]>
  nameOf: (userId: string) => string
}

/** The crew's clips for a challenge, newest first, playable inline. */
const NO_REACTIONS: Reaction[] = []

export function ClipFeed({ submissions, currentUserId, onReload, emptyText, reactions, nameOf }: ClipFeedProps) {
  return (
    <section aria-label="Clips">
      <SectionLabel aside={submissions.length || undefined}>Clips</SectionLabel>
      {submissions.length === 0 ? (
        <p className={styles.empty}>{emptyText}</p>
      ) : (
        <ul className={styles.list}>
          {submissions.map((s) => (
            <li key={s.id} className={styles.clip}>
              <div className={styles.header}>
                <Avatar name={s.displayName ?? '?'} path={s.avatarPath} highlight={s.userId === currentUserId} />
                <div className={styles.who}>
                  <p className={styles.name}>
                    {s.displayName ?? 'Former member'}
                    {s.userId === currentUserId && <span className={styles.you}>You</span>}
                  </p>
                  <p className={styles.time}>{formatShortDateTime(s.submittedAt)}</p>
                </div>
              </div>
              {s.caption && <p className={styles.caption}>{s.caption}</p>}
              {/* Keys: a replaced clip gets a fresh player and reaction row. Siblings need
                  different keys, or React can leave stale copies behind on updates. */}
              <VideoPlayer key={`video:${s.videoPath}`} url={s.url} onReload={onReload} expired={s.expired} />
              {reactions && (
                <ReactionBar
                  key={`reactions:${s.videoPath}`}
                  onToggle={(emoji) => toggleReaction(s.id, emoji)}
                  reactions={reactions.get(s.id) ?? NO_REACTIONS}
                  currentUserId={currentUserId}
                  nameOf={nameOf}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
