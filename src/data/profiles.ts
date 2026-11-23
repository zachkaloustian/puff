import { supabase } from '../lib/supabase'
import { normalizeUsername } from '../lib/validation'
import type { Profile } from '../types/database'

export async function fetchProfile(userId: string): Promise<Profile> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single()
  if (error) throw error
  return data
}

export async function updateProfile(
  userId: string,
  changes: { username: string; display_name: string },
): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .update({ username: normalizeUsername(changes.username), display_name: changes.display_name.trim() })
    .eq('id', userId)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function isUsernameAvailable(username: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('username_available', { candidate: normalizeUsername(username) })
  if (error) throw error
  return data
}
