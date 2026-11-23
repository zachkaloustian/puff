import { useCallback } from 'react'
import { fetchPuffSystemStatus } from '../../data/challenges'
import { useAsyncData } from '../../lib/useAsyncData'
import { useNow } from '../../lib/useNow'
import { SectionLabel } from '../ui/SectionLabel'
import { Stamp } from '../ui/Stamp'
import styles from './PuffCheckerStatus.module.css'

function ago(iso: string, now: number): string {
  const mins = Math.round((now - Date.parse(iso)) / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`
}

/**
 * Admin view of the scheduled job that finalizes deadlines. Reads the real state
 * from the database: it only says "running" if the job exists and has run recently.
 */
export function PuffCheckerStatus() {
  const now = useNow(30_000)
  const load = useCallback(() => fetchPuffSystemStatus(), [])
  const status = useAsyncData(load)
  const s = status.data

  let tone: 'lime' | 'muted' | 'danger' = 'muted'
  let label = 'Checking…'
  let detail = ''

  if (status.error && !s) {
    tone = 'danger'
    label = 'Unknown'
    detail = 'Couldn’t reach the database to check the deadline job.'
  } else if (s) {
    const lastRunMs = s.last_run_at ? now - Date.parse(s.last_run_at) : Infinity
    if (!s.scheduler_installed) {
      tone = 'danger'
      label = 'Not set up'
      detail =
        'Deadlines are only finalized when someone opens an overdue challenge. Set up the scheduler (README → Automatic Puffs) so Puffs land on time.'
    } else if (!s.scheduler_active) {
      tone = 'danger'
      label = 'Paused'
      detail = 'The deadline job exists but is turned off in Supabase (Integrations → Cron).'
    } else if (lastRunMs > 5 * 60_000) {
      tone = 'danger'
      label = 'Not running'
      detail = s.last_run_at
        ? `Scheduled, but its last run was ${ago(s.last_run_at, now)}. Check Integrations → Cron for errors.`
        : 'Scheduled, but it hasn’t run yet. Give it a minute, then check Integrations → Cron.'
    } else {
      tone = 'lime'
      label = 'Running'
      detail = `Checks deadlines every minute. Last check ${ago(s.last_run_at!, now)}.`
    }
    if (s.overdue_challenges > 0) {
      detail += ` ${s.overdue_challenges} challenge${s.overdue_challenges === 1 ? '' : 's'} waiting to be finalized.`
    }
  }

  return (
    <section aria-label="Puff checker">
      <SectionLabel>Puff checker</SectionLabel>
      <div className={styles.row}>
        <Stamp tone={tone} solid={tone === 'lime'}>
          {label}
        </Stamp>
        <button type="button" className={styles.refresh} onClick={status.reload}>
          Refresh
        </button>
      </div>
      {detail && <p className={styles.detail}>{detail}</p>}
    </section>
  )
}
