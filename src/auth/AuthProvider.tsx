import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchProfile } from '../data/profiles'
import { toError } from '../lib/errors'
import { supabase } from '../lib/supabase'
import type { Profile } from '../types/database'
import { AuthContext, type AuthState } from './authContext'

type ProfileState = { userId: string; profile: Profile | null; error: Error | null }

function loadProfile(userId: string): Promise<ProfileState> {
  return fetchProfile(userId).then(
    (profile) => ({ userId, profile, error: null }),
    (error) => ({ userId, profile: null, error: toError(error) }),
  )
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [profileState, setProfileState] = useState<ProfileState | null>(null)

  useEffect(() => {
    // Fires INITIAL_SESSION immediately, then on every sign-in / sign-out / refresh.
    // Keep this callback synchronous — Supabase warns against awaiting inside it.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setReady(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id ?? null

  // A sign-in saved on this device can outlive its account (e.g. the account was
  // deleted). Ask the server once per account; if it no longer recognizes it,
  // sign out locally so the person lands on the sign-in screen instead of
  // getting "permission denied" errors. Network trouble is not a reason to sign out.
  useEffect(() => {
    if (!userId) return
    supabase.auth.getUser().then(({ error }) => {
      const gone = error && 'status' in error && [401, 403, 404].includes(error.status as number)
      if (gone) void supabase.auth.signOut({ scope: 'local' })
    })
  }, [userId])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    loadProfile(userId).then((next) => !cancelled && setProfileState(next))
    return () => {
      cancelled = true
    }
  }, [userId])

  const refreshProfile = useCallback(async () => {
    if (userId) setProfileState(await loadProfile(userId))
  }, [userId])

  // Ignore a profile that belongs to a previous session.
  const current = profileState?.userId === userId ? profileState : null

  const value = useMemo<AuthState>(
    () => ({
      ready,
      session,
      user: session?.user ?? null,
      profile: current?.profile ?? null,
      profileError: current?.error ?? null,
      refreshProfile,
    }),
    [ready, session, current, refreshProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
