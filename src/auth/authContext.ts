import type { Session, User } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'
import type { Profile } from '../types/database'

export type AuthState = {
  /** False until the stored session has been checked on startup. */
  ready: boolean
  session: Session | null
  user: User | null
  profile: Profile | null
  profileError: Error | null
  refreshProfile: () => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
