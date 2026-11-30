import { useState } from 'react'
import type { Reaction } from '../../data/reactions'
import { friendlyError } from '../../lib/errors'
import { REACTION_EMOJI, type ReactionEmoji } from '../../types/database'
import styles from './ReactionBar.module.css'

type ReactionBarProps = {
  /** Adds or removes the viewer's emoji on this video. Resolves true if it was added. */
  onToggle: (emoji: ReactionEmoji) => Promise<boolean>
  reactions: Reaction[]
  currentUserId: string | undefined
  nameOf: (userId: string) => string
}

/** Emoji reactions on one video (a clip or the trick video). Updates instantly and rolls back if the server says no. */
export function ReactionBar({ onToggle, reactions, currentUserId, nameOf }: ReactionBarProps) {
  // Start over whenever fresh reactions arrive from the server.
  const [state, setState] = useState({ source: reactions, list: reactions })
  if (state.source !== reactions) setState({ source: reactions, list: reactions })
  const list = state.list

  const [busy, setBusy] = useState<ReactionEmoji | null>(null)
  const [error, setError] = useState<string | null>(null)

  const mine = (emoji: ReactionEmoji) => list.some((r) => r.emoji === emoji && r.userId === currentUserId)

  async function toggle(emoji: ReactionEmoji) {
    if (!currentUserId || busy) return
    const before = list
    const adding = !mine(emoji)
    setError(null)
    setBusy(emoji)
    setState((s) => ({
      ...s,
      list: adding
        ? [...s.list, { userId: currentUserId, emoji }]
        : s.list.filter((r) => !(r.emoji === emoji && r.userId === currentUserId)),
    }))
    try {
      const added = await onToggle(emoji)
      if (added !== adding) {
        // Someone (e.g. this account on another device) toggled it meanwhile; match the server.
        setState((s) => ({
          ...s,
          list: added
            ? [...s.list, { userId: currentUserId, emoji }]
            : s.list.filter((r) => !(r.emoji === emoji && r.userId === currentUserId)),
        }))
      }
    } catch (err) {
      setState((s) => ({ ...s, list: before }))
      setError(friendlyError(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.bar} role="group" aria-label="Reactions">
        {REACTION_EMOJI.map((emoji) => {
          const who = list.filter((r) => r.emoji === emoji)
          const pressed = mine(emoji)
          const names = who.map((r) => (r.userId === currentUserId ? 'You' : nameOf(r.userId)))
          return (
            <button
              key={emoji}
              type="button"
              className={`${styles.reaction} ${pressed ? styles.mine : ''}`}
              aria-pressed={pressed}
              aria-label={`${emoji} ${who.length}${pressed ? ', including you' : ''}`}
              title={names.length ? names.join(', ') : undefined}
              disabled={!currentUserId || busy === emoji}
              onClick={() => void toggle(emoji)}
            >
              <span aria-hidden="true">{emoji}</span>
              {who.length > 0 && <span className={styles.count}>{who.length}</span>}
            </button>
          )
        })}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
