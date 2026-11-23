import { isRouteErrorResponse, useRouteError } from 'react-router'
import { Button } from '../components/ui/Button'
import { StatusScreen } from '../components/ui/StatusScreen'

/** A page's code file is gone: the site was redeployed while this tab was open. */
function isStaleBuildError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /dynamically imported module|module script failed|importing a module script|error loading dynamically/i.test(message)
}

/** Shown instead of a blank screen when a page crashes or can't load. */
export function RouteError() {
  const error = useRouteError()
  const reload = () => window.location.reload()

  if (isStaleBuildError(error)) {
    return (
      <StatusScreen title="New version available" action={<Button onClick={reload}>Reload</Button>}>
        <p>Puff was updated while you had it open. Reload to get the latest version.</p>
      </StatusScreen>
    )
  }

  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <StatusScreen title="Bailed." action={<Button onClick={() => window.location.assign('/')}>Back to the spot</Button>}>
        <p>This page doesn’t exist.</p>
      </StatusScreen>
    )
  }

  if (!navigator.onLine) {
    return (
      <StatusScreen title="You’re offline" action={<Button onClick={reload}>Try again</Button>}>
        <p>Puff needs a connection. Check your Wi-Fi or data and try again.</p>
      </StatusScreen>
    )
  }

  return (
    <StatusScreen
      title="Something broke"
      action={
        <>
          <Button onClick={reload}>Reload</Button>
          <Button variant="ghost" onClick={() => window.location.assign('/')}>
            Go home
          </Button>
        </>
      }
    >
      <p>That screen hit an error. Reloading usually fixes it. If it keeps happening, tell an admin what you tapped.</p>
    </StatusScreen>
  )
}
