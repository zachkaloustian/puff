// Client-side checks that mirror the database constraints, so people get
// instant feedback instead of a constraint error. The database still enforces them.

export const USERNAME_RULES = '3–20 characters: lowercase letters, numbers, underscores.'
export const MIN_PASSWORD_LENGTH = 8

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase()
}

export function validateUsername(value: string): string | null {
  return /^[a-z0-9_]{3,20}$/.test(normalizeUsername(value)) ? null : `Usernames are ${USERNAME_RULES}`
}

export function validateDisplayName(value: string): string | null {
  const length = value.trim().length
  return length >= 1 && length <= 40 ? null : 'Display name must be 1–40 characters.'
}

export function validateCrewName(value: string): string | null {
  const length = value.trim().length
  return length >= 2 && length <= 40 ? null : 'Crew names are 2–40 characters.'
}

export function validateChallengeTitle(value: string): string | null {
  const length = value.trim().length
  return length >= 2 && length <= 80 ? null : 'Titles are 2–80 characters.'
}

export function validateChallengeDescription(value: string): string | null {
  return value.trim().length <= 1000 ? null : 'Descriptions can be up to 1,000 characters.'
}

export function validatePassword(value: string): string | null {
  return value.length >= MIN_PASSWORD_LENGTH ? null : `Use at least ${MIN_PASSWORD_LENGTH} characters.`
}

/** Strips spaces/dashes and upper-cases, so "ab12-cd34" works. */
export function normalizeInviteCode(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
}
