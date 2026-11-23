import { Navigate, Outlet } from 'react-router'
import { Button } from '../components/ui/Button'
import { StatusScreen } from '../components/ui/StatusScreen'
import { friendlyError } from '../lib/errors'
import { useCrew } from './crewContext'

/** Main app screens need a crew. Crewless users are sent to set one up. */
export function RequireCrew() {
  const { crews, error, refreshCrews } = useCrew()

  if (crews === null && error) {
    return (
      <StatusScreen
        title="Couldn’t load your crew"
        action={<Button onClick={() => void refreshCrews()}>Try again</Button>}
      >
        <p>{friendlyError(error)}</p>
      </StatusScreen>
    )
  }
  if (crews === null) return <StatusScreen>Loading your crew…</StatusScreen>
  if (crews.length === 0) return <Navigate to="/welcome" replace />
  return <Outlet />
}
