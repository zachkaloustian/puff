import styles from './SegmentedProgress.module.css'

type SegmentedProgressProps = {
  done: number
  total: number
  label: string
}

/** One slanted segment per person — reads like grip-tape stripes, not a loading bar. */
export function SegmentedProgress({ done, total, label }: SegmentedProgressProps) {
  return (
    <div className={styles.track} role="img" aria-label={label}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`${styles.segment} ${i < done ? styles.filled : ''}`} />
      ))}
    </div>
  )
}
