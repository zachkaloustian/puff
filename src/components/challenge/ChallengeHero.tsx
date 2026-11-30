import type { ReactNode } from 'react'
import { PHASE_DISPLAY, challengePhase, challengeWeek } from '../../lib/challenge'
import { formatCountdown, formatDateTime } from '../../lib/time'
import type { Challenge } from '../../types/database'
import { Stamp } from '../ui/Stamp'
import { VideoPlayer } from '../video/VideoPlayer'
import styles from './ChallengeHero.module.css'

type ChallengeHeroProps = {
  challenge: Challenge
  now: number
  /** Primary action under the deadline, e.g. the submit button. */
  action?: ReactNode
  /** The setter's trick video. url undefined = still loading. */
  demo?: {
    url: string | null | undefined
    byName: string | null
    onReload: () => void
    expired?: boolean
    /** Shown under the video, e.g. the emoji reactions. */
    footer?: ReactNode
  }
}

/** The challenge: big title, the trick video, the brief, its dates, and the main action. */
export function ChallengeHero({ challenge, now, action, demo }: ChallengeHeroProps) {
  const phase = challengePhase(challenge, now)
  const display = PHASE_DISPLAY[phase]

  const right =
    phase === 'scheduled'
      ? { label: 'Starts in', value: formatCountdown(challenge.starts_at, now) ?? 'Now', live: false }
      : phase === 'active'
        ? { label: 'Time left', value: formatCountdown(challenge.deadline, now) ?? 'Closed', live: true }
        : phase === 'closed'
          ? { label: 'Results', value: challenge.finalized_at ? 'Final' : 'Finalizing…', live: false }
          : phase === 'canceled'
            ? { label: 'Status', value: 'No Puffs', live: false }
            : { label: 'Status', value: 'Not published', live: false }

  return (
    <section className={styles.hero} aria-labelledby="challenge-title">
      <div className={styles.top}>
        <p className={styles.kicker}>Week {challengeWeek(challenge)} challenge</p>
        <Stamp tone={display.tone} solid={display.solid}>
          {display.label}
        </Stamp>
      </div>
      <h1 id="challenge-title" className={`${styles.title} ${phase === 'canceled' ? styles.struck : ''}`}>
        {challenge.title}
      </h1>
      {demo && (
        <figure className={styles.demo}>
          {demo.url === undefined ? (
            <p className={styles.starts}>Loading the trick video…</p>
          ) : (
            <VideoPlayer url={demo.url} onReload={demo.onReload} expired={demo.expired} />
          )}
          <figcaption className={styles.demoBy}>
            <span className={styles.demoTag}>Proof</span> Landed by {demo.byName ?? 'the setter'}
          </figcaption>
          {demo.footer}
        </figure>
      )}
      {challenge.description && <p className={styles.description}>{challenge.description}</p>}
      <p className={styles.starts}>
        {phase === 'scheduled' || phase === 'draft' ? 'Opens' : 'Opened'} {formatDateTime(challenge.starts_at)}
      </p>

      <dl className={styles.deadline}>
        <div>
          <dt>Deadline</dt>
          <dd>
            <time dateTime={challenge.deadline}>{formatDateTime(challenge.deadline)}</time>
          </dd>
        </div>
        <div>
          <dt>{right.label}</dt>
          <dd className={`${styles.big} ${right.live ? styles.live : ''}`}>{right.value}</dd>
        </div>
      </dl>

      {action}
    </section>
  )
}
