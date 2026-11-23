import { createContext, useContext } from 'react'
import type { MyCrew } from '../data/crews'

export type CrewState = {
  /** null until the first load finishes. */
  crews: MyCrew[] | null
  error: Error | null
  /** The crew the app is currently showing. Falls back to the first crew. */
  activeCrew: MyCrew | null
  setActiveCrewId: (id: string) => void
  refreshCrews: () => Promise<void>
}

export const CrewContext = createContext<CrewState | null>(null)

export function useCrew(): CrewState {
  const ctx = useContext(CrewContext)
  if (!ctx) throw new Error('useCrew must be used inside <CrewProvider>')
  return ctx
}

/** For screens that only render once a crew exists (inside <RequireCrew>). */
export function useActiveCrew(): MyCrew {
  const { activeCrew } = useCrew()
  if (!activeCrew) throw new Error('useActiveCrew must be used inside <RequireCrew>')
  return activeCrew
}
