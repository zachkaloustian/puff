import type { ComponentType } from 'react'
import { createBrowserRouter } from 'react-router'
import { GuestOnly, RequireAuth } from './auth/guards'
import { AppShell } from './components/layout/AppShell'
import { AuthLayout } from './components/layout/AuthLayout'
import { StatusScreen } from './components/ui/StatusScreen'
import { RequireCrew } from './crew/RequireCrew'
import { RouteError } from './pages/RouteError'

// Each screen's code is downloaded the first time it's opened, so phones only
// load what they show. While a screen loads, the current one stays visible.
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => ({
  lazy: async () => ({ Component: (await load())[name] }),
})

const loadingScreen = <StatusScreen>Loading…</StatusScreen>

export const router = createBrowserRouter([
  // Signed out: sign in / sign up.
  {
    element: <GuestOnly />,
    errorElement: <RouteError />,
    hydrateFallbackElement: loadingScreen,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { path: '/login', ...page(() => import('./pages/auth/LoginPage'), 'LoginPage') },
          { path: '/signup', ...page(() => import('./pages/auth/SignupPage'), 'SignupPage') },
        ],
      },
    ],
  },
  // Signed in.
  {
    element: <RequireAuth />,
    errorElement: <RouteError />,
    hydrateFallbackElement: loadingScreen,
    children: [
      // Crew setup (no tab bar).
      {
        element: <AuthLayout />,
        children: [{ path: '/welcome', ...page(() => import('./pages/auth/WelcomePage'), 'WelcomePage') }],
      },
      // Main app — requires being in at least one crew.
      {
        element: <RequireCrew />,
        children: [
          {
            path: '/',
            element: <AppShell />,
            children: [
              {
                // Errors inside a page keep the tab bar so you can navigate away.
                errorElement: <RouteError />,
                children: [
                  { index: true, ...page(() => import('./pages/HomePage'), 'HomePage') },
                  { path: 'crew', ...page(() => import('./pages/CrewPage'), 'CrewPage') },
                  { path: 'crew/leaderboard', ...page(() => import('./pages/LeaderboardPage'), 'LeaderboardPage') },
                  { path: 'crew/members/:userId', ...page(() => import('./pages/MemberPage'), 'MemberPage') },
                  { path: 'history', ...page(() => import('./pages/HistoryPage'), 'HistoryPage') },
                  { path: 'profile', ...page(() => import('./pages/ProfilePage'), 'ProfilePage') },
                  { path: 'challenges/new', ...page(() => import('./pages/ChallengeFormPage'), 'ChallengeFormPage') },
                  { path: 'challenges/:challengeId', ...page(() => import('./pages/ChallengePage'), 'ChallengePage') },
                  {
                    path: 'challenges/:challengeId/edit',
                    ...page(() => import('./pages/ChallengeFormPage'), 'ChallengeFormPage'),
                  },
                  { path: '*', ...page(() => import('./pages/NotFoundPage'), 'NotFoundPage') },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
])
