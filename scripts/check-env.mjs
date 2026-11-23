// Runs before the production build on Netlify (see netlify.toml).
// Fails the deploy with a clear message instead of publishing a site that can't
// reach Supabase, or one that leaks a secret key into the browser bundle.

const url = process.env.VITE_SUPABASE_URL?.trim() ?? ''
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''
const problems = []

if (!url) problems.push('VITE_SUPABASE_URL is not set.')
else if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)) {
  problems.push(`VITE_SUPABASE_URL should look like https://<project-ref>.supabase.co (got "${url}").`)
}

if (!key) problems.push('VITE_SUPABASE_PUBLISHABLE_KEY is not set.')
else if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') {
  problems.push(
    'VITE_SUPABASE_PUBLISHABLE_KEY is a SECRET key. Use the publishable key (sb_publishable_…), ' +
      'and rotate the secret key in Supabase since it has been pasted somewhere it shouldn’t be.',
  )
}

if (problems.length) {
  console.error('\n✖ Puff can’t be built for production:\n')
  for (const p of problems) console.error(`  • ${p}`)
  console.error('\nSet them in Netlify → Site configuration → Environment variables, then redeploy.\n')
  process.exit(1)
}
console.log('✓ Supabase environment variables look right.')

function jwtRole(value) {
  const payload = value.split('.')[1]
  if (!payload) return null
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString()).role ?? null
  } catch {
    return null
  }
}
