import { Navigate, Outlet, useLocation } from 'react-router'
import { Button } from '../components/ui/Button'
import { StatusScreen } from '../components/ui/StatusScreen'
import { CrewProvider } from '../crew/CrewProvider'
import { friendlyError } from '../lib/errors'
import { useAuth } from './authContext'

export type FromState = { from?: string } | null

/** Signed-in area. Sends guests to /login and remembers where they were going. */
export function RequireAuth() {
  const { ready, user, profile, profileError, refreshProfile } = useAuth()
  const location = useLocation()

  if (!ready) return <StatusScreen>Loading…</StatusScreen>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname } satisfies FromState} />

  if (profileError) {
    return (
      <StatusScreen
        title="Couldn’t load your profile"
        action={<Button onClick={() => void refreshProfile()}>Try again</Button>}
      >
        <p>{friendlyError(profileError)}</p>
      </StatusScreen>
    )
  }
  if (!profile) return <StatusScreen>Loading your profile…</StatusScreen>

  return (
    <CrewProvider key={user.id} userId={user.id}>
      <Outlet />
    </CrewProvider>
  )
}

/** Sign in / sign up. Already signed-in users go straight into the app. */
export function GuestOnly() {
  const { ready, user } = useAuth()
  const location = useLocation()
  const from = (location.state as FromState)?.from

  if (!ready) return <StatusScreen>Loading…</StatusScreen>
  if (user) return <Navigate to={from && from !== '/login' ? from : '/'} replace />
  return <Outlet />
}
