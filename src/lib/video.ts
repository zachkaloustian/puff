// Video file rules shared by the picker and the uploader. The Storage bucket
// enforces the same limits server-side (see the video_submissions migration).

export const VIDEO_BUCKET = 'challenge-videos'

/** Matches the bucket's file_size_limit. Supabase's Free plan caps uploads at 50 MB. */
const maxMb = Number(import.meta.env.VITE_MAX_VIDEO_MB) || 50
export const MAX_VIDEO_BYTES = maxMb * 1024 * 1024

export const CAPTION_MAX = 280

/** Signed playback links last an hour; the feed re-signs whenever it reloads. */
export const SIGNED_URL_TTL_SECONDS = 60 * 60

const TYPES: Record<string, string> = {
  mov: 'video/quicktime', // iPhone default
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  webm: 'video/webm',
}

/** File extension + MIME type we'll store, or null if it's not a supported video. */
export function videoTypeOf(file: File): { ext: string; contentType: string } | null {
  const byType = Object.entries(TYPES).find(([, type]) => type === file.type)
  if (byType) return { ext: byType[0], contentType: byType[1] }
  // Some pickers leave `type` empty; fall back to the extension.
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  return ext in TYPES ? { ext, contentType: TYPES[ext] } : null
}

/** A human message if the file can't be uploaded, otherwise null. */
export function checkVideoFile(file: File): string | null {
  if (!videoTypeOf(file)) return 'That file isn’t a supported video. Pick a .mov or .mp4 clip.'
  if (file.size === 0) return 'That video is empty. Pick it again.'
  if (file.size > MAX_VIDEO_BYTES) {
    return `This clip is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_VIDEO_BYTES)}. Trim it in Photos (Edit → drag the ends of the timeline) and try again.`
  }
  return null
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return ''
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
