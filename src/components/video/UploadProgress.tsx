import { formatBytes } from '../../lib/video'
import { Button } from '../ui/Button'
import { ProgressBar } from '../ui/ProgressBar'
import styles from './UploadProgress.module.css'

type UploadProgressProps = {
  sent: number
  total: number
  onPause: () => void
}

export function UploadProgress({ sent, total, onPause }: UploadProgressProps) {
  const pct = total > 0 ? sent / total : 0
  return (
    <div className={styles.progress} aria-live="polite">
      <ProgressBar value={pct} label="Upload progress" />
      <p className={styles.text}>
        <span>Uploading {Math.round(pct * 100)}%</span>
        <span>
          {formatBytes(sent)} of {formatBytes(total)}
        </span>
      </p>
      <p className={styles.hint}>Keep Puff open until this finishes.</p>
      <Button variant="ghost" block onClick={onPause}>
        Pause upload
      </Button>
    </div>
  )
}
