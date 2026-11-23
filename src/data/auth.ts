import { supabase } from '../lib/supabase'
import { normalizeUsername } from '../lib/validation'

type SignUpInput = {
  email: string
  password: string
  username: string
  displayName: string
}

/**
 * Creates the account. The database trigger turns `username` / `display_name`
 * metadata into the profile row. Returns whether the user is signed in right
 * away (false when the project requires email confirmation).
 */
export async function signUp({ email, password, username, displayName }: SignUpInput) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { username: normalizeUsername(username), display_name: displayName.trim() },
      emailRedirectTo: window.location.origin,
    },
  })
  if (error) throw error
  return { signedIn: Boolean(data.session) }
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw error
}

export async function signOut() {
  const { error } = await supabase.auth.signOut()
  if (error) throw error
}
