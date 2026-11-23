import { useCallback, useEffect, useMemo, useState } from 'react'
import { toError } from './errors'

type Settled<T> = {
  token: object
  load: () => Promise<T>
  data?: T
  error: Error | null
}

/**
 * Runs `load` and tracks its result. Pass a memoized function (useCallback);
 * a new function means new data. `reload()` re-runs it while keeping the
 * current data on screen. Pass `null` to skip loading.
 */
export function useAsyncData<T>(load: (() => Promise<T>) | null) {
  const [version, setVersion] = useState(0)
  const [settled, setSettled] = useState<Settled<T> | null>(null)

  // A fresh token per (load, version) pair identifies the latest request.
  const token = useMemo(() => ({ load, version }), [load, version])

  useEffect(() => {
    const run = token.load
    if (!run) return
    let cancelled = false
    run().then(
      (data) => !cancelled && setSettled({ token, load: run, data, error: null }),
      (error) => !cancelled && setSettled({ token, load: run, error: toError(error) }),
    )
    return () => {
      cancelled = true
    }
  }, [token])

  const reload = useCallback(() => setVersion((v) => v + 1), [])

  const sameSource = settled?.load === load
  const isLatest = settled?.token === token

  return {
    data: sameSource ? settled?.data : undefined,
    error: isLatest ? (settled?.error ?? null) : null,
    loading: Boolean(load) && !isLatest,
    reload,
  }
}
