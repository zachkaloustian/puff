import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/ui/Button'
import { FormMessage } from '../../components/ui/FormMessage'
import { TextField } from '../../components/ui/TextField'
import { signIn } from '../../data/auth'
import { friendlyError } from '../../lib/errors'
import styles from './AuthForm.module.css'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await signIn(email, password)
      // <GuestOnly> redirects into the app once the session arrives.
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <p className={styles.kicker}>Welcome back</p>
      <h1 className={styles.title}>Drop in.</h1>
      <p className={styles.subtitle}>Sign in to see this week’s challenge.</p>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" size="lg" block disabled={submitting || !email || !password}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <p className={styles.footer}>
        New to the crew? <Link to="/signup">Create an account</Link>
      </p>
    </>
  )
}
