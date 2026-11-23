// Timestamps travel as ISO-8601 instants (UTC) and are only converted to the
// viewer's local time for display or for <input type="datetime-local">.

const DAY: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }

/** "Sun, Nov 1 · 11:59 PM PST" in the viewer's locale and time zone. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  const day = d.toLocaleDateString(undefined, DAY)
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  return `${day} · ${time}`
}

/** "Tue 4:12 PM" — for timestamps inside the current week. */
export function formatShortDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

/** Compact countdown to `iso`: "4d 6h", "5h 12m", "18m", "<1m". Null once it has passed. */
export function formatCountdown(iso: string, now: number): string | null {
  const ms = Date.parse(iso) - now
  if (ms <= 0) return null
  const mins = Math.floor(ms / 60_000)
  const days = Math.floor(mins / 1440)
  const hours = Math.floor((mins % 1440) / 60)
  if (days >= 1) return `${days}d ${hours}h`
  if (hours >= 1) return `${hours}h ${mins % 60}m`
  return mins >= 1 ? `${mins}m` : '<1m'
}

/** The viewer's IANA time zone, e.g. "America/Los_Angeles". */
export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

const pad = (n: number) => String(n).padStart(2, '0')

/** ISO instant → "2026-11-01T23:59" in local time, for datetime-local inputs. */
export function toLocalInputValue(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** datetime-local value (local time) → ISO instant, or null if empty/invalid. */
export function fromLocalInputValue(value: string): string | null {
  if (!value) return null
  const d = new Date(value) // A date-time string without an offset is parsed as local time.
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** Default window for a new challenge: now → this Sunday 11:59 PM (next Sunday if that's under a day away). */
export function defaultChallengeWindow(now: Date): { startsAt: string; deadline: string } {
  const start = new Date(now)
  start.setSeconds(0, 0)

  const deadline = new Date(start)
  const day = deadline.getDay() || 7 // Monday = 1 … Sunday = 7
  deadline.setDate(deadline.getDate() + (7 - day))
  deadline.setHours(23, 59, 0, 0)
  if (deadline.getTime() - start.getTime() < 24 * 60 * 60 * 1000) {
    deadline.setDate(deadline.getDate() + 7)
  }

  return { startsAt: start.toISOString(), deadline: deadline.toISOString() }
}
