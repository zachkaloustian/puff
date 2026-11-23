import { RouterProvider } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { isSupabaseConfigured } from './lib/supabase'
import { SetupRequiredPage } from './pages/SetupRequiredPage'
import { router } from './router'

export default function App() {
  if (!isSupabaseConfigured) return <SetupRequiredPage />

  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}
