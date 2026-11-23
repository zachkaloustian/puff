import { USERNAME_RULES } from './validation'

/** Turns Supabase / network errors into short, human messages. */
export function friendlyError(error: unknown): string {
  const message = errorMessage(error)

  if (/failed to fetch|network ?error|load failed/i.test(message)) {
    return 'Can’t reach the server. Check your connection and try again.'
  }
  // PostgREST can't find a table/function: the database is behind the app's migrations.
  if (/in the schema cache/i.test(message)) {
    return 'The database is missing an update. Apply the newest file in supabase/migrations, then try again.'
  }
  if (/invalid login credentials/i.test(message)) return 'Wrong email or password.'
  if (/email not confirmed/i.test(message)) return 'Confirm your email first — check your inbox.'
  if (/user already registered/i.test(message)) return 'That email already has an account. Try signing in.'
  // The sign-up trigger fails when the username was taken between the check and the insert.
  if (/database error saving new user/i.test(message)) return 'That username was just taken. Try another.'
  if (/profiles_username_key|duplicate key.*username/i.test(message)) return 'That username is taken.'
  if (/profiles_username_check/i.test(message)) return `Usernames are ${USERNAME_RULES}`
  if (/profiles_display_name_check/i.test(message)) return 'Display name must be 1–40 characters.'
  if (/crews_name_check/i.test(message)) return 'Crew names are 2–40 characters.'
  if (/challenges_title_check/i.test(message)) return 'Titles are 2–80 characters.'
  if (/challenges_description_check/i.test(message)) return 'Descriptions can be up to 1,000 characters.'
  if (/challenges_deadline_after_start/i.test(message)) return 'The deadline has to be after the start.'
  if (/rate limit/i.test(message)) return 'Too many attempts. Wait a minute and try again.'

  return message || 'Something went wrong. Try again.'
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message
  }
  return typeof error === 'string' ? error : ''
}

export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(errorMessage(error) || 'Unknown error')
}
