interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  /** Per-clip upload limit in MB. Must not exceed the bucket / project limit. Default 50. */
  readonly VITE_MAX_VIDEO_MB?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
