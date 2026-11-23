import { supabase } from '../lib/supabase'
import type { CrewRole } from '../types/database'

export type MemberStats = {
  userId: string
  username: string
  displayName: string
  avatarPath: string | null
  role: CrewRole
  joinedAt: string
  completed: number
  puffs: number
  /** Canceled challenges + admin-excused weeks. Never a penalty. */
  exempt: number
  /** 0–100, or null before any decided result. */
  completionPct: number | null
  currentStreak: number
  longestStreak: number
}

/**
 * Stats for every current member of a crew, calculated by the database
 * (public.crew_member_stats) so every screen uses the same rules.
 * Fails for anyone who isn't in the crew.
 */
export async function fetchCrewStats(crewId: string): Promise<MemberStats[]> {
  const { data, error } = await supabase.rpc('crew_member_stats', { target_crew: crewId })
  if (error) throw error
  return data.map((r) => ({
    userId: r.user_id,
    username: r.username,
    displayName: r.display_name,
    avatarPath: r.avatar_path ?? null,
    role: r.role,
    joinedAt: r.joined_at,
    completed: r.completed,
    puffs: r.puffs,
    exempt: r.exempt,
    completionPct: r.completion_pct,
    currentStreak: r.current_streak,
    longestStreak: r.longest_streak,
  }))
}
