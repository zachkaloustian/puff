import { createClient } from '@supabase/supabase-js'
import type { Database } from '../types/database'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

/** True when the key looks like a secret / service_role key, which must never ship to browsers. */
function isSecretKey(value: string): boolean {
  if (value.startsWith('sb_secret_')) return true
  // Legacy JWT-style keys carry their role in the payload.
  const payload = value.split('.')[1]
  if (!payload) return false
  try {
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'
  } catch {
    return false
  }
}

if (key && isSecretKey(key)) {
  throw new Error(
    'VITE_SUPABASE_PUBLISHABLE_KEY is a secret (service_role) key. Use the publishable key instead and rotate the secret key.',
  )
}

export const isSupabaseConfigured = Boolean(url && key)

/** Public project URL and publishable key, for the few calls made outside supabase-js (resumable uploads). */
export const supabaseUrl = url ?? ''
export const supabaseKey = key ?? ''

// When env vars are missing the app renders a setup screen and never calls this
// client, so the fallback values are never used for real requests.
export const supabase = createClient<Database>(url || 'http://localhost', key || 'not-configured', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})
