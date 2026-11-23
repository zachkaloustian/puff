import { supabase } from '../lib/supabase'
import { randomUuid } from './submissions'

export const AVATAR_BUCKET = 'avatars'

/** Signed links last an hour; cached ones are dropped a bit before that. */
const URL_TTL_SECONDS = 60 * 60
const CACHE_MS = 50 * 60 * 1000

/**
 * Uploads a prepared JPEG to {user}/{random}.jpg, points the profile at it, and
 * deletes the previous picture. Returns the new path.
 */
export async function uploadAvatar(userId: string, image: Blob): Promise<string> {
  const path = `${userId}/${randomUuid()}.jpg`
  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, image, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error

  let old: string | null
  try {
    old = await setAvatarPath(path)
  } catch (err) {
    void supabase.storage.from(AVATAR_BUCKET).remove([path]) // nothing points to it
    throw err
  }
  if (old) void supabase.storage.from(AVATAR_BUCKET).remove([old]) // best effort
  return path
}

/** Goes back to initials and deletes the stored picture. */
export async function removeAvatar(): Promise<void> {
  const old = await setAvatarPath(null)
  if (old) void supabase.storage.from(AVATAR_BUCKET).remove([old])
}

async function setAvatarPath(path: string | null): Promise<string | null> {
  const { data, error } = await supabase.rpc('set_avatar', { new_path: path })
  if (error) throw error
  return data
}

// ─── Signed URLs, shared by every <Avatar> on screen ─────────────────────────
// Requests made in the same tick are signed together in one call.

const cache = new Map<string, { url: string | null; expires: number }>()
let pending: Map<string, ((url: string | null) => void)[]> | null = null

/** The cached signed URL (or null if signing failed), or undefined if it needs fetching. */
export function cachedAvatarUrl(path: string): string | null | undefined {
  const hit = cache.get(path)
  return hit && hit.expires > Date.now() ? hit.url : undefined
}

export function signAvatarUrl(path: string): Promise<string | null> {
  const cached = cachedAvatarUrl(path)
  if (cached !== undefined) return Promise.resolve(cached)

  return new Promise((resolve) => {
    if (!pending) {
      pending = new Map()
      queueMicrotask(flush)
    }
    const waiting = pending.get(path) ?? []
    waiting.push(resolve)
    pending.set(path, waiting)
  })
}

async function flush() {
  const batch = pending!
  pending = null
  const paths = [...batch.keys()]
  const { data } = await supabase.storage
    .from(AVATAR_BUCKET)
    .createSignedUrls(paths, URL_TTL_SECONDS)
    .catch(() => ({ data: null }))
  const urls = new Map(data?.map((d) => [d.path, d.error ? null : d.signedUrl]))
  for (const [path, resolvers] of batch) {
    const url = urls.get(path) ?? null
    // Failures are retried sooner (e.g. after a network blip).
    cache.set(path, { url, expires: Date.now() + (url ? CACHE_MS : 30_000) })
    resolvers.forEach((resolve) => resolve(url))
  }
}
