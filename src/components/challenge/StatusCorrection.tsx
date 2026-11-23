import { useState, type FormEvent } from 'react'
import type { Participant } from '../../data/challenges'
import { friendlyError } from '../../lib/errors'
import type { ParticipantStatus } from '../../types/database'
import { Button } from '../ui/Button'
import { FormMessage } from '../ui/FormMessage'
import { TextAreaField } from '../ui/TextAreaField'
import styles from './StatusCorrection.module.css'

type Option = { status: ParticipantStatus; label: string; help: string }

type StatusCorrectionProps = {
  participant: Participant
  /** Results are locked in (deadline job ran, or the challenge was canceled). */
  finalized: boolean
  canceled: boolean
  onSave: (status: ParticipantStatus, reason: string) => Promise<void>
  onClose: () => void
}

/** Admin-only: set a member's status by hand, with a reason saved to the history. */
export function StatusCorrection({ participant, finalized, canceled, onSave, onClose }: StatusCorrectionProps) {
  const options: Option[] = [
    { status: 'completed', label: 'Completed', help: 'They landed it.' },
    ...(canceled ? [] : [{ status: 'puffed' as const, label: 'Puffed', help: 'It doesn’t count.' }]),
    { status: 'exempt', label: 'Excused', help: 'No Puff this time (injury, away…).' },
    ...(finalized || canceled
      ? []
      : [{ status: 'pending' as const, label: 'Automatic', help: 'Let their clip and the deadline decide.' }]),
  ]

  const [status, setStatus] = useState<ParticipantStatus | null>(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!status) {
      setError('Pick a status.')
      return
    }
    if (reason.trim().length < 3) {
      setError('Add a short reason. The crew can see it in the history.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSave(status, reason)
    } catch (err) {
      setError(friendlyError(err))
      setSaving(false)
    }
  }

  return (
    <form className={styles.panel} onSubmit={handleSubmit} noValidate>
      <p className={styles.title}>Correct {participant.displayName}’s status</p>
      <div className={styles.options} role="radiogroup" aria-label="New status">
        {options.map((o) => (
          <button
            key={o.status}
            type="button"
            role="radio"
            aria-checked={status === o.status}
            className={`${styles.option} ${status === o.status ? styles.selected : ''}`}
            onClick={() => setStatus(o.status)}
            disabled={saving || (o.status === participant.status && participant.adminOverride)}
          >
            <span className={styles.optionLabel}>{o.label}</span>
            <span className={styles.optionHelp}>{o.help}</span>
          </button>
        ))}
      </div>
      <TextAreaField
        label="Reason"
        placeholder="e.g. Clip was posted in the group chat before the deadline"
        rows={2}
        maxLength={280}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        hint="Saved to the challenge history. Everyone in the crew can see it."
        disabled={saving}
      />
      {error && <FormMessage>{error}</FormMessage>}
      <div className={styles.actions}>
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save correction'}
        </Button>
        <Button variant="ghost" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
