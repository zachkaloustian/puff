// Types for the Supabase database, matching supabase/migrations.
// Written by hand in the same shape the Supabase CLI generates. Once the project
// is linked you can regenerate it instead:
//   npx supabase gen types typescript --project-id <your-project-ref> --schema public > src/types/database.ts

export type CrewRole = 'admin' | 'member'
export type ChallengeStatus = 'draft' | 'published' | 'canceled'
/** Stored outcome, decided by the database (submissions, the deadline job, cancel, admin corrections). */
export type ParticipantStatus = 'pending' | 'completed' | 'puffed' | 'exempt'
/** Same as ParticipantStatus; the status view reports the stored value. */
export type EffectiveStatus = ParticipantStatus
export type AuditSource = 'submission' | 'deadline' | 'cancel' | 'admin' | 'trick_video' | 'migration' | 'manual'

/** Must match the check on public.submission_reactions.emoji. */
export const REACTION_EMOJI = ['🔥', '🤯', '🤙', '💀', '👏'] as const
export type ReactionEmoji = (typeof REACTION_EMOJI)[number]

/** One row of public.crew_member_stats() — see that migration for the definitions. */
export type MemberStatsRow = {
  user_id: string
  username: string
  display_name: string
  role: CrewRole
  joined_at: string
  completed: number
  puffs: number
  /** Canceled challenges + admin-excused weeks. Never a penalty. */
  exempt: number
  /** completed / (completed + puffs), 0–100. Null before any decided result. */
  completion_pct: number | null
  current_streak: number
  longest_streak: number
  last_result_at: string | null
  avatar_path: string | null
}

export type PuffSystemStatus = {
  scheduler_installed: boolean
  scheduler_active: boolean
  last_run_at: string | null
  last_run_source: string | null
  total_runs: number
  overdue_challenges: number
  checked_at: string
}

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          username: string
          display_name: string
          /** Object path in the private `avatars` bucket. Set via set_avatar(). */
          avatar_path: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          username: string
          display_name: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          username?: string
          display_name?: string
        }
        Relationships: []
      }
      crews: {
        Row: {
          id: string
          name: string
          invite_code: string
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          invite_code: string
          created_by?: string | null
          created_at?: string
        }
        Update: {
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: 'crews_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      crew_members: {
        Row: {
          crew_id: string
          user_id: string
          role: CrewRole
          joined_at: string
        }
        Insert: {
          crew_id: string
          user_id: string
          role?: CrewRole
          joined_at?: string
        }
        Update: {
          role?: CrewRole
        }
        Relationships: [
          {
            foreignKeyName: 'crew_members_crew_id_fkey'
            columns: ['crew_id']
            isOneToOne: false
            referencedRelation: 'crews'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'crew_members_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      challenges: {
        Row: {
          id: string
          crew_id: string
          title: string
          description: string
          starts_at: string
          deadline: string
          status: ChallengeStatus
          created_by: string | null
          created_at: string
          updated_at: string
          published_at: string | null
          canceled_at: string | null
          canceled_by: string | null
          /** The admin's clip of landing the trick (Storage path), required to publish. */
          demo_video_path: string | null
          demo_content_type: string | null
          demo_size_bytes: number | null
          demo_uploaded_by: string | null
          demo_uploaded_at: string | null
          /** The trick video's file was removed by the automatic cleanup. */
          demo_expired_at: string | null
          /** Set when the deadline job (or a cancel) locked in the results. */
          finalized_at: string | null
        }
        Insert: {
          id?: string
          crew_id: string
          title: string
          description?: string
          starts_at: string
          deadline: string
          status?: ChallengeStatus
          created_by?: string | null
        }
        Update: {
          title?: string
          description?: string
          starts_at?: string
          deadline?: string
        }
        Relationships: [
          {
            foreignKeyName: 'challenges_crew_id_fkey'
            columns: ['crew_id']
            isOneToOne: false
            referencedRelation: 'crews'
            referencedColumns: ['id']
          },
        ]
      }
      challenge_submissions: {
        Row: {
          id: string
          challenge_id: string
          user_id: string
          /** Object path in the private `challenge-videos` Storage bucket. */
          video_path: string
          caption: string
          content_type: string
          size_bytes: number
          submitted_at: string
          /** The clip's file was removed by the automatic cleanup (results stay). */
          video_expired_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          challenge_id: string
          user_id: string
          video_path: string
          caption?: string
          content_type: string
          size_bytes: number
        }
        Update: {
          caption?: string
        }
        Relationships: [
          {
            foreignKeyName: 'challenge_submissions_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      challenge_participants: {
        Row: {
          challenge_id: string
          user_id: string
          status: ParticipantStatus
          completed_at: string | null
          marked_by: string | null
          /** An admin set this status by hand; automatic rules leave it alone. */
          admin_override: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          challenge_id: string
          user_id: string
          status?: ParticipantStatus
        }
        Update: {
          status?: ParticipantStatus
          completed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'challenge_participants_challenge_id_fkey'
            columns: ['challenge_id']
            isOneToOne: false
            referencedRelation: 'challenges'
            referencedColumns: ['id']
          },
        ]
      }
      participant_status_audit: {
        Row: {
          id: number
          challenge_id: string
          user_id: string
          old_status: ParticipantStatus | null
          new_status: ParticipantStatus
          source: AuditSource
          reason: string | null
          /** Null = the system (deadline job / automatic rules). */
          changed_by: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      demo_reactions: {
        Row: {
          challenge_id: string
          user_id: string
          emoji: ReactionEmoji
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      submission_reactions: {
        Row: {
          submission_id: string
          user_id: string
          emoji: ReactionEmoji
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: {
      challenge_participant_statuses: {
        Row: {
          challenge_id: string
          crew_id: string
          user_id: string
          status: ParticipantStatus
          completed_at: string | null
          marked_by: string | null
          effective_status: EffectiveStatus
          challenge_status: ChallengeStatus
          starts_at: string
          deadline: string
          /** Null once the person has left the crew. */
          username: string | null
          display_name: string | null
          admin_override: boolean
          finalized_at: string | null
          avatar_path: string | null
          /** Joined the crew after this challenge started: missing it means EXEMPT, not PUFFED. */
          joined_late: boolean
        }
        Relationships: []
      }
    }
    Functions: {
      username_available: { Args: { candidate: string }; Returns: boolean }
      create_crew: { Args: { crew_name: string }; Returns: string }
      join_crew: { Args: { code: string }; Returns: string }
      regenerate_invite_code: { Args: { target_crew: string }; Returns: string }
      set_member_role: {
        Args: { target_crew: string; target_user: string; new_role: CrewRole }
        Returns: undefined
      }
      remove_member: { Args: { target_crew: string; target_user: string }; Returns: undefined }
      leave_crew: { Args: { target_crew: string }; Returns: undefined }
      create_challenge: {
        Args: {
          target_crew: string
          challenge_title: string
          challenge_description: string
          new_starts_at: string
          new_deadline: string
        }
        Returns: string
      }
      update_challenge: {
        Args: {
          target_challenge: string
          challenge_title: string
          challenge_description: string
          new_starts_at: string
          new_deadline: string
        }
        Returns: undefined
      }
      publish_challenge: { Args: { target_challenge: string }; Returns: undefined }
      cancel_challenge: { Args: { target_challenge: string }; Returns: undefined }
      /** completed | puffed | exempt = set by hand; pending = back to automatic (before finalizing). */
      admin_set_participant_status: {
        Args: { target_challenge: string; target_user: string; new_status: ParticipantStatus; reason: string }
        Returns: undefined
      }
      /** Finalizes the challenge if its deadline (+ grace) has passed. True if it did. */
      finalize_challenge_if_due: { Args: { target_challenge: string }; Returns: boolean }
      puff_system_status: { Args: Record<string, never>; Returns: PuffSystemStatus }
      /** Attaches the trick video. Returns the replaced path (to delete), or null. */
      set_challenge_demo: {
        Args: { target_challenge: string; new_video_path: string }
        Returns: string | null
      }
      /** Returns the replaced clip's object path (to delete), or null. */
      submit_video: {
        Args: { target_challenge: string; new_video_path: string; new_caption: string }
        Returns: string | null
      }
      /** Totals, streaks and completion % for every current member (crew members only). */
      crew_member_stats: { Args: { target_crew: string }; Returns: MemberStatsRow[] }
      /** Adds or removes the caller’s reaction on a clip. True if it was added. */
      /** Points the caller's profile at an uploaded picture (null clears it). Returns the old path. */
      set_avatar: { Args: { new_path: string | null }; Returns: string | null }
      /** Adds or removes the caller's reaction on a trick video. True if it was added. */
      toggle_demo_reaction: { Args: { target_challenge: string; reaction: ReactionEmoji }; Returns: boolean }
      toggle_reaction: { Args: { target_submission: string; reaction: ReactionEmoji }; Returns: boolean }
    }
    Enums: {
      crew_role: CrewRole
      challenge_status: ChallengeStatus
      participant_status: ParticipantStatus
    }
    CompositeTypes: { [_ in never]: never }
  }
}

export type Profile = Database['public']['Tables']['profiles']['Row']
export type Crew = Database['public']['Tables']['crews']['Row']
export type Challenge = Database['public']['Tables']['challenges']['Row']
export type ParticipantStatusRow = Database['public']['Views']['challenge_participant_statuses']['Row']
