import { useCallback, useState } from 'react'
import { useAuth } from '../auth/authContext'
import { MemberRow } from '../components/crew/MemberRow'
import { PuffCheckerStatus } from '../components/crew/PuffCheckerStatus'
import { Button, ButtonLink } from '../components/ui/Button'
import { FormMessage } from '../components/ui/FormMessage'
import { PageHeader } from '../components/ui/PageHeader'
import { SectionLabel } from '../components/ui/SectionLabel'
import { Stamp } from '../components/ui/Stamp'
import { useActiveCrew, useCrew } from '../crew/crewContext'
import {
  fetchRoster,
  leaveCrew,
  regenerateInviteCode,
  removeMember,
  setMemberRole,
  type RosterEntry,
} from '../data/crews'
import { fetchCrewStats } from '../data/stats'
import { friendlyError } from '../lib/errors'
import { statsLine } from '../lib/leaderboard'
import { useAsyncData } from '../lib/useAsyncData'
import styles from './CrewPage.module.css'

type Notice = { tone: 'error' | 'success'; text: string }

export function CrewPage() {
  const { user } = useAuth()
  const { crews, setActiveCrewId, refreshCrews } = useCrew()
  const crew = useActiveCrew()
  const isAdmin = crew.role === 'admin'

  const loadRoster = useCallback(() => fetchRoster(crew.id), [crew.id])
  const roster = useAsyncData(loadRoster)
  // Stats are extra detail on each row; the roster still works if they fail.
  const loadStats = useCallback(() => fetchCrewStats(crew.id), [crew.id])
  const stats = useAsyncData(loadStats)
  const statsById = new Map(stats.data?.map((s) => [s.userId, s]))

  const [openMemberId, setOpenMemberId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  async function run(action: () => Promise<unknown>, success?: string) {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      if (success) setNotice({ tone: 'success', text: success })
    } catch (err) {
      setNotice({ tone: 'error', text: friendlyError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(crew.invite_code)
      setNotice({ tone: 'success', text: 'Invite code copied.' })
    } catch {
      setNotice({ tone: 'error', text: 'Couldn’t copy. Press and hold the code to copy it.' })
    }
  }

  const newCode = () =>
    window.confirm('Make a new invite code? The current code will stop working.') &&
    run(async () => {
      await regenerateInviteCode(crew.id)
      await refreshCrews()
    }, 'New invite code ready.')

  const changeRole = (entry: RosterEntry) => {
    const makeAdmin = entry.role !== 'admin'
    void run(async () => {
      await setMemberRole(crew.id, entry.profile.id, makeAdmin ? 'admin' : 'member')
      setOpenMemberId(null)
      roster.reload()
      stats.reload()
    }, makeAdmin ? `${entry.profile.display_name} is now an admin.` : `${entry.profile.display_name} is no longer an admin.`)
  }

  const kick = (entry: RosterEntry) =>
    window.confirm(`Remove ${entry.profile.display_name} from ${crew.name}?`) &&
    run(async () => {
      await removeMember(crew.id, entry.profile.id)
      setOpenMemberId(null)
      roster.reload()
      stats.reload()
    }, `${entry.profile.display_name} was removed.`)

  const leave = () =>
    window.confirm(`Leave ${crew.name}? You’ll need a new invite code to get back in.`) &&
    run(async () => {
      await leaveCrew(crew.id)
      await refreshCrews()
    })

  const members = roster.data ?? []
  const code = crew.invite_code

  return (
    <>
      <PageHeader
        kicker={roster.data ? `${members.length} ${members.length === 1 ? 'skater' : 'skaters'}` : 'Your crew'}
        title={crew.name}
        subtitle={isAdmin ? 'You’re an admin of this crew.' : 'Private crew — members only.'}
      />

      {crews && crews.length > 1 && (
        <nav className={styles.switcher} aria-label="Switch crew">
          {crews.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`${styles.switch} ${c.id === crew.id ? styles.switchActive : ''}`}
              aria-pressed={c.id === crew.id}
              onClick={() => {
                setActiveCrewId(c.id)
                setOpenMemberId(null)
                setNotice(null)
              }}
            >
              {c.name}
            </button>
          ))}
        </nav>
      )}

      {notice && <FormMessage tone={notice.tone}>{notice.text}</FormMessage>}

      <div className={styles.leaderboard}>
        <ButtonLink to="/crew/leaderboard" block>
          Leaderboard
        </ButtonLink>
      </div>

      <SectionLabel>Invite code</SectionLabel>
      <div className={styles.invite}>
        <p className={styles.code} aria-label={`Invite code ${code.split('').join(' ')}`}>
          {code.slice(0, 4)}
          <span className={styles.codeGap} aria-hidden="true" />
          {code.slice(4)}
        </p>
        <p className={styles.inviteHint}>Anyone with this code can join. Only share it with the crew.</p>
        <div className={styles.inviteActions}>
          <Button variant="ghost" onClick={copyCode}>
            Copy code
          </Button>
          {isAdmin && (
            <Button variant="ghost" onClick={() => void newCode()} disabled={busy}>
              New code
            </Button>
          )}
        </div>
      </div>

      <SectionLabel aside={roster.data ? members.length : undefined}>Members</SectionLabel>
      {roster.error && !roster.data ? (
        <div className={styles.stack}>
          <FormMessage>{friendlyError(roster.error)}</FormMessage>
          <Button variant="ghost" onClick={roster.reload}>
            Try again
          </Button>
        </div>
      ) : !roster.data ? (
        <p className={styles.muted}>Loading members…</p>
      ) : (
        <ul className={styles.list}>
          {members.map((entry) => {
            const isYou = entry.profile.id === user?.id
            const canManage = isAdmin && !isYou
            const open = openMemberId === entry.profile.id
            const s = statsById.get(entry.profile.id)
            return (
              <MemberRow
                key={entry.profile.id}
                to={`/crew/members/${entry.profile.id}`}
                name={entry.profile.display_name}
                handle={entry.profile.username}
                avatarPath={entry.profile.avatar_path}
                meta={s ? statsLine(s) : undefined}
                isYou={isYou}
                trailing={
                  <>
                    {entry.role === 'admin' && <Stamp tone="lime">Admin</Stamp>}
                    {canManage && (
                      <button
                        type="button"
                        className={styles.manage}
                        aria-expanded={open}
                        aria-label={`Manage ${entry.profile.display_name}`}
                        onClick={() => setOpenMemberId(open ? null : entry.profile.id)}
                      >
                        <span aria-hidden="true">•••</span>
                      </button>
                    )}
                  </>
                }
              >
                {open && (
                  <div className={styles.memberActions}>
                    <Button variant="ghost" onClick={() => changeRole(entry)} disabled={busy}>
                      {entry.role === 'admin' ? 'Remove admin' : 'Make admin'}
                    </Button>
                    <Button
                      variant="ghost"
                      className={styles.danger}
                      onClick={() => void kick(entry)}
                      disabled={busy}
                    >
                      Remove from crew
                    </Button>
                  </div>
                )}
              </MemberRow>
            )
          })}
        </ul>
      )}

      {isAdmin && <PuffCheckerStatus />}

      <div className={styles.footer}>
        <ButtonLink to="/welcome" variant="ghost" block>
          Join or start another crew
        </ButtonLink>
        <Button variant="ghost" block className={styles.danger} onClick={() => void leave()} disabled={busy}>
          Leave crew
        </Button>
      </div>
    </>
  )
}
