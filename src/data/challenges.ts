import { supabase } from '../lib/supabase'
import type {
  AuditSource,
  Challenge,
  EffectiveStatus,
  ParticipantStatus,
  PuffSystemStatus,
} from '../types/database'

export type ChallengeInput = {
  title: string
  description: string
  /** ISO-8601 instants (UTC). */
  startsAt: string
  deadline: string
}

export type Participant = {
  userId: string
  /** Null once the person has left the crew. */
  displayName: string | null
  username: string | null
  avatarPath: string | null
  status: EffectiveStatus
  completedAt: string | null
  /** An admin set this status by hand. */
  adminOverride: boolean
  /** Joined after the challenge started: no Puff if they miss it. */
  joinedLate: boolean
}

/** One challenge in a member’s history, with how it went for them. */
export type MemberResult = {
  status: ParticipantStatus
  completedAt: string | null
  adminOverride: boolean
  /** They have a clip on file for it. */
  hasClip: boolean
  challenge: Pick<Challenge, 'id' | 'title' | 'starts_at' | 'deadline' | 'status' | 'finalized_at'>
}

/** All challenges the viewer can see in a crew, newest first. Admins also get drafts. */
export async function fetchCrewChallenges(crewId: string): Promise<Challenge[]> {
  const { data, error } = await supabase
    .from('challenges')
    .select('*')
    .eq('crew_id', crewId)
    .order('starts_at', { ascending: false })
  if (error) throw error
  return data
}

export async function fetchChallenge(challengeId: string): Promise<Challenge | null> {
  const { data, error } = await supabase.from('challenges').select('*').eq('id', challengeId).maybeSingle()
  if (error) throw error
  return data
}

/** Participants and their stored status, as decided by the database. */
export async function fetchParticipants(challengeIds: string[]): Promise<Map<string, Participant[]>> {
  const byChallenge = new Map<string, Participant[]>()
  if (challengeIds.length === 0) return byChallenge

  const { data, error } = await supabase
    .from('challenge_participant_statuses')
    .select('challenge_id, user_id, display_name, username, avatar_path, effective_status, completed_at, admin_override, joined_late')
    .in('challenge_id', challengeIds)
  if (error) throw error

  for (const row of data) {
    const list = byChallenge.get(row.challenge_id) ?? []
    list.push({
      userId: row.user_id,
      displayName: row.display_name,
      username: row.username,
      avatarPath: row.avatar_path ?? null,
      status: row.effective_status,
      completedAt: row.completed_at,
      adminOverride: row.admin_override,
      joinedLate: row.joined_late ?? false,
    })
    byChallenge.set(row.challenge_id, list)
  }
  return byChallenge
}

/** Every challenge a member took part in within one crew, most recent deadline first. */
export async function fetchMemberHistory(userId: string, crewId: string): Promise<MemberResult[]> {
  const { data, error } = await supabase
    .from('challenge_participants')
    .select('status, completed_at, admin_override, challenge:challenges!inner(id, title, starts_at, deadline, status, finalized_at, crew_id)')
    .eq('user_id', userId)
    .eq('challenge.crew_id', crewId)
  if (error) throw error
  if (data.length === 0) return []

  const ids = data.map((r) => r.challenge.id)
  const { data: clips, error: clipError } = await supabase
    .from('challenge_submissions')
    .select('challenge_id')
    .eq('user_id', userId)
    .in('challenge_id', ids)
  if (clipError) throw clipError
  const withClip = new Set(clips.map((c) => c.challenge_id))

  return data
    .map((r) => ({
      status: r.status,
      completedAt: r.completed_at,
      adminOverride: r.admin_override,
      hasClip: withClip.has(r.challenge.id),
      challenge: r.challenge,
    }))
    .sort((a, b) => Date.parse(b.challenge.deadline) - Date.parse(a.challenge.deadline))
}

/** How many clips each challenge has. */
export async function fetchClipCounts(challengeIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (challengeIds.length === 0) return counts
  const { data, error } = await supabase.from('challenge_submissions').select('challenge_id').in('challenge_id', challengeIds)
  if (error) throw error
  for (const row of data) counts.set(row.challenge_id, (counts.get(row.challenge_id) ?? 0) + 1)
  return counts
}

export async function createChallenge(crewId: string, input: ChallengeInput): Promise<string> {
  const { data, error } = await supabase.rpc('create_challenge', {
    target_crew: crewId,
    challenge_title: input.title.trim(),
    challenge_description: input.description.trim(),
    new_starts_at: input.startsAt,
    new_deadline: input.deadline,
  })
  if (error) throw error
  return data
}

export async function updateChallenge(challengeId: string, input: ChallengeInput): Promise<void> {
  const { error } = await supabase.rpc('update_challenge', {
    target_challenge: challengeId,
    challenge_title: input.title.trim(),
    challenge_description: input.description.trim(),
    new_starts_at: input.startsAt,
    new_deadline: input.deadline,
  })
  if (error) throw error
}

export async function publishChallenge(challengeId: string): Promise<void> {
  const { error } = await supabase.rpc('publish_challenge', { target_challenge: challengeId })
  if (error) throw error
}

/** Drafts are discarded; published challenges become canceled (nobody is puffed). */
export async function cancelChallenge(challengeId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_challenge', { target_challenge: challengeId })
  if (error) throw error
}

/** Attaches an uploaded trick video. Returns the replaced file's path, if any. */
export async function setChallengeDemo(challengeId: string, path: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('set_challenge_demo', {
    target_challenge: challengeId,
    new_video_path: path,
  })
  if (error) throw error
  return data
}

/**
 * Admin correction, saved to the challenge's status history with the reason.
 * 'pending' hands the member back to the automatic rules (only before results are final).
 */
export async function correctParticipantStatus(
  challengeId: string,
  userId: string,
  status: ParticipantStatus,
  reason: string,
): Promise<void> {
  const { error } = await supabase.rpc('admin_set_participant_status', {
    target_challenge: challengeId,
    target_user: userId,
    new_status: status,
    reason: reason.trim(),
  })
  if (error) throw error
}

/**
 * Asks the server to finalize this challenge if its deadline (+ grace) has passed.
 * The scheduled job normally does this; this is the fallback when someone opens
 * an overdue challenge. Returns true if it finalized it.
 */
export async function finalizeChallengeIfDue(challengeId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('finalize_challenge_if_due', { target_challenge: challengeId })
  if (error) throw error
  return data
}

export type StatusChange = {
  id: number
  userId: string
  from: ParticipantStatus | null
  to: ParticipantStatus
  source: AuditSource
  reason: string | null
  /** Null = the system. */
  changedBy: string | null
  at: string
}

/** Status history for a challenge, newest first. Pass sources to filter (e.g. only admin corrections). */
export async function fetchStatusHistory(challengeId: string, sources?: AuditSource[]): Promise<StatusChange[]> {
  let query = supabase
    .from('participant_status_audit')
    .select('id, user_id, old_status, new_status, source, reason, changed_by, created_at')
    .eq('challenge_id', challengeId)
    .order('id', { ascending: false })
  if (sources) query = query.in('source', sources)
  const { data, error } = await query
  if (error) throw error
  return data.map((r) => ({
    id: r.id,
    userId: r.user_id,
    from: r.old_status,
    to: r.new_status,
    source: r.source,
    reason: r.reason,
    changedBy: r.changed_by,
    at: r.created_at,
  }))
}

/** Scheduler health: is the deadline job installed, and when did it last run. */
export async function fetchPuffSystemStatus(): Promise<PuffSystemStatus> {
  const { data, error } = await supabase.rpc('puff_system_status')
  if (error) throw error
  return data
}
