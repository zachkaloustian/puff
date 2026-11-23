import type { EffectiveStatus } from '../../types/database'
import { Stamp } from '../ui/Stamp'

const STATUS_DISPLAY: Record<EffectiveStatus, { label: string; tone: 'lime' | 'muted' | 'danger'; solid: boolean }> = {
  completed: { label: 'Completed', tone: 'lime', solid: true },
  pending: { label: 'Pending', tone: 'muted', solid: false },
  puffed: { label: 'Puffed', tone: 'danger', solid: true },
  // Canceled challenge — nobody gets a Puff.
  exempt: { label: 'Exempt', tone: 'muted', solid: false },
}

export function StatusTag({ status }: { status: EffectiveStatus }) {
  const { label, tone, solid } = STATUS_DISPLAY[status]
  return (
    <Stamp tone={tone} solid={solid}>
      {label}
    </Stamp>
  )
}
