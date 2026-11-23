import { StatusScreen } from '../components/ui/StatusScreen'

/** Shown instead of the app when the Supabase env vars are missing. */
export function SetupRequiredPage() {
  return (
    <StatusScreen title="Not connected yet">
      <p>Puff can’t find its Supabase settings.</p>
      <p>
        Copy <code>.env.example</code> to <code>.env.local</code>, fill in <code>VITE_SUPABASE_URL</code> and{' '}
        <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>, then restart <code>npm run dev</code>.
      </p>
    </StatusScreen>
  )
}
