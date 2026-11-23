import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchMyCrews, type MyCrew } from '../data/crews'
import { toError } from '../lib/errors'
import { CrewContext, type CrewState } from './crewContext'

// Which crew to show is a per-device convenience, so localStorage is fine here.
const storageKey = (userId: string) => `puff.activeCrew.${userId}`

function readStored(userId: string): string | null {
  try {
    return localStorage.getItem(storageKey(userId))
  } catch {
    return null
  }
}

function writeStored(userId: string, crewId: string) {
  try {
    localStorage.setItem(storageKey(userId), crewId)
  } catch {
    // Private mode / storage disabled — the choice just won't persist.
  }
}

function loadCrews(userId: string): Promise<MyCrew[] | Error> {
  return fetchMyCrews(userId).catch(toError)
}

/** Loads the signed-in user's crews. Mount with `key={userId}` so it resets per user. */
export function CrewProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [crews, setCrews] = useState<MyCrew[] | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [preferredId, setPreferredId] = useState<string | null>(() => readStored(userId))

  const apply = useCallback((result: MyCrew[] | Error) => {
    if (result instanceof Error) {
      setError(result)
    } else {
      setCrews(result)
      setError(null)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    loadCrews(userId).then((result) => !cancelled && apply(result))
    return () => {
      cancelled = true
    }
  }, [userId, apply])

  const refreshCrews = useCallback(async () => apply(await loadCrews(userId)), [userId, apply])

  const setActiveCrewId = useCallback(
    (id: string) => {
      setPreferredId(id)
      writeStored(userId, id)
    },
    [userId],
  )

  const value = useMemo<CrewState>(() => {
    const activeCrew = crews?.find((c) => c.id === preferredId) ?? crews?.[0] ?? null
    return { crews, error, activeCrew, setActiveCrewId, refreshCrews }
  }, [crews, error, preferredId, setActiveCrewId, refreshCrews])

  return <CrewContext.Provider value={value}>{children}</CrewContext.Provider>
}
