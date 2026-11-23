import { supabase } from '../lib/supabase'
import { normalizeInviteCode } from '../lib/validation'
import type { Crew, CrewRole, Profile } from '../types/database'

export type MyCrew = Crew & { role: CrewRole }

export type RosterEntry = {
  role: CrewRole
  joinedAt: string
  profile: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_path'>
}

/** Crews the user belongs to, oldest membership first. */
export async function fetchMyCrews(userId: string): Promise<MyCrew[]> {
  const { data, error } = await supabase
    .from('crew_members')
    .select('role, joined_at, crew:crews(id, name, invite_code, created_by, created_at)')
    .eq('user_id', userId)
    .order('joined_at')
  if (error) throw error
  return data.flatMap((row) => (row.crew ? [{ ...row.crew, role: row.role }] : []))
}

export async function fetchRoster(crewId: string): Promise<RosterEntry[]> {
  const { data, error } = await supabase
    .from('crew_members')
    .select('role, joined_at, profile:profiles(id, username, display_name, avatar_path)')
    .eq('crew_id', crewId)
    .order('joined_at')
  if (error) throw error
  return data.flatMap((row) =>
    row.profile ? [{ role: row.role, joinedAt: row.joined_at, profile: row.profile }] : [],
  )
}

export async function createCrew(name: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_crew', { crew_name: name.trim() })
  if (error) throw error
  return data
}

export async function joinCrew(code: string): Promise<string> {
  const { data, error } = await supabase.rpc('join_crew', { code: normalizeInviteCode(code) })
  if (error) throw error
  return data
}

export async function regenerateInviteCode(crewId: string): Promise<string> {
  const { data, error } = await supabase.rpc('regenerate_invite_code', { target_crew: crewId })
  if (error) throw error
  return data
}

export async function setMemberRole(crewId: string, userId: string, role: CrewRole): Promise<void> {
  const { error } = await supabase.rpc('set_member_role', {
    target_crew: crewId,
    target_user: userId,
    new_role: role,
  })
  if (error) throw error
}

export async function removeMember(crewId: string, userId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_member', { target_crew: crewId, target_user: userId })
  if (error) throw error
}

export async function leaveCrew(crewId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_crew', { target_crew: crewId })
  if (error) throw error
}
