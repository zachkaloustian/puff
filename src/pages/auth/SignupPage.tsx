import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Button, ButtonLink } from '../../components/ui/Button'
import { FormMessage } from '../../components/ui/FormMessage'
import { TextField } from '../../components/ui/TextField'
import { signUp } from '../../data/auth'
import { isUsernameAvailable } from '../../data/profiles'
import { friendlyError } from '../../lib/errors'
import {
  MIN_PASSWORD_LENGTH,
  USERNAME_RULES,
  validateDisplayName,
  validatePassword,
  validateUsername,
} from '../../lib/validation'
import styles from './AuthForm.module.css'

type Fields = { displayName: string; username: string; email: string; password: string }
type FieldErrors = Partial<Record<keyof Fields, string>>

function validate(fields: Fields): FieldErrors {
  const errors: FieldErrors = {}
  const displayName = validateDisplayName(fields.displayName)
  const username = validateUsername(fields.username)
  const password = validatePassword(fields.password)
  if (displayName) errors.displayName = displayName
  if (username) errors.username = username
  if (!/^\S+@\S+\.\S+$/.test(fields.email.trim())) errors.email = 'Enter a valid email.'
  if (password) errors.password = password
  return errors
}

export function SignupPage() {
  const [fields, setFields] = useState<Fields>({ displayName: '', username: '', email: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [confirmationSentTo, setConfirmationSentTo] = useState<string | null>(null)

  const set = (key: keyof Fields) => (e: ChangeEvent<HTMLInputElement>) => {
    setFields((f) => ({ ...f, [key]: e.target.value }))
    setFieldErrors((errs) => ({ ...errs, [key]: undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const errors = validate(fields)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    try {
      if (!(await isUsernameAvailable(fields.username))) {
        setFieldErrors({ username: 'That username is taken.' })
        return
      }
      const { signedIn } = await signUp(fields)
      // Signed in right away → <GuestOnly> redirects. Otherwise email confirmation is on.
      if (!signedIn) setConfirmationSentTo(fields.email.trim())
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setSubmitting(false)
    }
  }

  if (confirmationSentTo) {
    return (
      <>
        <p className={styles.kicker}>Almost in</p>
        <h1 className={styles.title}>Check your email.</h1>
        <p className={styles.subtitle}>
          We sent a confirmation link to <strong>{confirmationSentTo}</strong>. Tap it, then come back and
          sign in.
        </p>
        <p className={`${styles.note} ${styles.form}`}>
          On iPhone, if you’re using Puff from your Home Screen: the link opens in Safari. After confirming,
          return to the Home Screen app and sign in there.
        </p>
        <div className={styles.form}>
          <ButtonLink to="/login" size="lg" block>
            Go to sign in
          </ButtonLink>
        </div>
      </>
    )
  }

  return (
    <>
      <p className={styles.kicker}>New skater</p>
      <h1 className={styles.title}>Join the session.</h1>
      <p className={styles.subtitle}>Make an account, then start a crew or join one with a code.</p>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextField
          label="Display name"
          hint="What the crew sees. You can change it later."
          autoComplete="nickname"
          maxLength={40}
          value={fields.displayName}
          onChange={set('displayName')}
          error={fieldErrors.displayName}
        />
        <TextField
          label="Username"
          prefix="@"
          hint={USERNAME_RULES}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={20}
          value={fields.username}
          onChange={set('username')}
          error={fieldErrors.username}
        />
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          value={fields.email}
          onChange={set('email')}
          error={fieldErrors.email}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          value={fields.password}
          onChange={set('password')}
          error={fieldErrors.password}
        />
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" size="lg" block disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>

      <p className={styles.footer}>
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </>
  )
}
