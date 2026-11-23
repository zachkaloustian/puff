import { supabase } from '../lib/supabase'
import type { ReactionEmoji } from '../types/database'

export type Reaction = { userId: string; emoji: ReactionEmoji }

/** Reactions on these clips, grouped by submission id. RLS limits it to the viewer's crews. */
export async function fetchReactions(submissionIds: string[]): Promise<Map<string, Reaction[]>> {
  const bySubmission = new Map<string, Reaction[]>()
  if (submissionIds.length === 0) return bySubmission

  const { data, error } = await supabase
    .from('submission_reactions')
    .select('submission_id, user_id, emoji')
    .in('submission_id', submissionIds)
    .order('created_at')
  if (error) throw error

  for (const row of data) {
    const list = bySubmission.get(row.submission_id) ?? []
    list.push({ userId: row.user_id, emoji: row.emoji })
    bySubmission.set(row.submission_id, list)
  }
  return bySubmission
}

/** Adds the reaction, or removes it if the viewer already left it. Returns true if added. */
export async function toggleReaction(submissionId: string, emoji: ReactionEmoji): Promise<boolean> {
  const { data, error } = await supabase.rpc('toggle_reaction', { target_submission: submissionId, reaction: emoji })
  if (error) throw error
  return data
}
