import type { DetailedError, Upload } from 'tus-js-client'
import { supabase, supabaseKey, supabaseUrl } from '../lib/supabase'
import { SIGNED_URL_TTL_SECONDS, VIDEO_BUCKET } from '../lib/video'

export type Submission = {
  id: string
  challengeId: string
  userId: string
  /** Null once the person has left the crew. */
  displayName: string | null
  username: string | null
  avatarPath: string | null
  caption: string
  contentType: string
  sizeBytes: number
  submittedAt: string
  videoPath: string
  /** Short-lived signed playback URL, or null if signing failed. */
  url: string | null
  /** The video file was removed by the automatic cleanup (old challenge). */
  expired: boolean
}

/**
 * A challenge's clips, newest first, each with a signed playback URL.
 * The profile join names its foreign key: reactions also link clips to profiles,
 * so a bare profiles(...) embed is ambiguous and the API rejects it.
 */
export async function fetchSubmissions(challengeId: string): Promise<Submission[]> {
  const { data, error } = await supabase
    .from('challenge_submissions')
    .select('id, challenge_id, user_id, video_path, caption, content_type, size_bytes, submitted_at, video_expired_at, profile:profiles!challenge_submissions_user_id_fkey(display_name, username, avatar_path)')
    .eq('challenge_id', challengeId)
    .order('submitted_at', { ascending: false })
  if (error) throw error
  if (data.length === 0) return []

  // Storage policies decide who may sign: only members of the clip's crew.
  // Expired clips have no file left to sign.
  const playable = data.filter((row) => !row.video_expired_at).map((row) => row.video_path)
  const urlByPath = new Map<string | null, string | null>()
  if (playable.length > 0) {
    const { data: signed, error: signError } = await supabase.storage
      .from(VIDEO_BUCKET)
      .createSignedUrls(playable, SIGNED_URL_TTL_SECONDS)
    if (signError) throw signError
    for (const s of signed) urlByPath.set(s.path, s.error ? null : s.signedUrl)
  }

  return data.map((row) => ({
    id: row.id,
    challengeId: row.challenge_id,
    userId: row.user_id,
    displayName: row.profile?.display_name ?? null,
    username: row.profile?.username ?? null,
    avatarPath: row.profile?.avatar_path ?? null,
    caption: row.caption,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    submittedAt: row.submitted_at,
    videoPath: row.video_path,
    url: urlByPath.get(row.video_path) ?? null,
    expired: Boolean(row.video_expired_at),
  }))
}

/**
 * Random v4 UUID. crypto.randomUUID only exists on HTTPS/localhost, so on a phone
 * testing over http://<LAN IP> fall back to getRandomValues, which works everywhere.
 */
export function randomUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Object path the storage policies expect: {crew}/{challenge}/{user}/{random}.{ext} */
export function newVideoPath(crewId: string, challengeId: string, userId: string, ext: string): string {
  return `${crewId}/${challengeId}/${userId}/${randomUuid()}.${ext}`
}

/** Trick video path: {crew}/{challenge}/demo/{random}.{ext} — only crew admins may upload here. */
export function newDemoPath(crewId: string, challengeId: string, ext: string): string {
  return `${crewId}/${challengeId}/demo/${randomUuid()}.${ext}`
}

/** Signed playback URL for one stored video (null if the viewer isn't allowed). */
export async function signVideoUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(VIDEO_BUCKET).createSignedUrl(path, SIGNED_URL_TTL_SECONDS)
  return error ? null : data.signedUrl
}

/** Supabase's resumable (TUS) endpoint. The direct storage host is recommended for large files. */
function resumableEndpoint(): string {
  const url = new URL(supabaseUrl)
  if (url.hostname.endsWith('.supabase.co') && !url.hostname.includes('.storage.')) {
    url.hostname = url.hostname.replace('.supabase.co', '.storage.supabase.co')
  }
  return `${url.origin}/storage/v1/upload/resumable`
}

export type VideoUpload = {
  /** Resolves when the file is fully stored; rejects with UploadPausedError after pause(). */
  done: Promise<void>
  /** Stops the upload (can be resumed by starting again with the same file + path). */
  pause: () => void
}

export class UploadPausedError extends Error {
  constructor() {
    super('Upload paused')
  }
}

/**
 * Uploads a video in 6 MB chunks using Supabase's resumable upload endpoint.
 * Failed chunks retry automatically; starting again with the same file and path
 * resumes where it stopped instead of re-sending everything.
 */
export async function startVideoUpload(options: {
  file: File
  path: string
  contentType: string
  onProgress: (sent: number, total: number) => void
}): Promise<VideoUpload> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('You’ve been signed out. Sign in again to upload.')

  // The upload library is only downloaded when someone actually uploads.
  const tus = await import('tus-js-client')
  const { file, path, contentType, onProgress } = options
  let upload: Upload | undefined
  let rejectDone: (reason: unknown) => void = () => {}

  const done = new Promise<void>((resolve, reject) => {
    rejectDone = reject
    upload = new tus.Upload(file, {
      endpoint: resumableEndpoint(),
      retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
      headers: {
        authorization: `Bearer ${token}`,
        apikey: supabaseKey,
        'x-upsert': 'false', // never overwrite an existing object
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      // Resume only uploads of this exact file to this exact path.
      fingerprint: async (f) => ['puff', path, f.size, (f as File).lastModified].join(':'),
      metadata: {
        bucketName: VIDEO_BUCKET,
        objectName: path,
        contentType,
        cacheControl: '3600',
      },
      chunkSize: 6 * 1024 * 1024, // Supabase requires exactly 6 MB chunks
      onProgress,
      onSuccess: () => resolve(),
      onError: reject,
    })

    upload
      .findPreviousUploads()
      .then((previous) => {
        if (previous[0]) upload!.resumeFromPreviousUpload(previous[0])
        upload!.start()
      })
      .catch(reject)
  })

  return {
    done,
    pause: () => {
      void upload?.abort(false)
      rejectDone(new UploadPausedError())
    },
  }
}

/** Human message for a failed upload. */
export function uploadErrorMessage(error: unknown, maxLabel: string): string {
  // tus-js-client's DetailedError carries the server response (checked by shape so
  // this module doesn't have to load the library just to read an error).
  const response = (error as Partial<DetailedError> | null)?.originalResponse ?? null
  const status = response?.getStatus() ?? 0
  const body = (response?.getBody() ?? '').toLowerCase()

  if (status === 413 || body.includes('maximum allowed size') || body.includes('payload too large')) {
    return `This clip is over the ${maxLabel} limit. Trim it in Photos and try again.`
  }
  if (status === 415 || body.includes('mime type')) return 'That video format isn’t supported. Use a .mov or .mp4 clip.'
  if (body.includes('jwt') || body.includes('expired')) return 'Your session expired. Refresh the app and try again.'
  if (status === 401 || status === 403 || body.includes('row-level security')) {
    return 'Uploads are closed for you on this challenge — the deadline may have passed.'
  }
  if (!response || status === 0) {
    return 'The connection dropped. Tap Retry — it picks up where it left off.'
  }
  return `Upload failed (error ${status}). Tap Retry.`
}

/** Records (or replaces) the caller's clip. Returns the replaced file's path, if any. */
export async function submitVideo(challengeId: string, path: string, caption: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('submit_video', {
    target_challenge: challengeId,
    new_video_path: path,
    new_caption: caption.trim(),
  })
  if (error) throw error
  return data
}

/** Deletes an uploaded file nobody points to (a replaced clip or a failed save). Best effort. */
export async function deleteUnusedVideo(path: string): Promise<void> {
  await supabase.storage.from(VIDEO_BUCKET).remove([path])
}
