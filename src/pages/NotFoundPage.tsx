import { ButtonLink } from '../components/ui/Button'
import { PageHeader } from '../components/ui/PageHeader'

export function NotFoundPage() {
  return (
    <>
      <PageHeader kicker="404" title="Bailed." subtitle="This page doesn’t exist. Shake it off." />
      <ButtonLink to="/">Back to the spot</ButtonLink>
    </>
  )
}
