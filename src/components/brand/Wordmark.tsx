import { APP_NAME } from '../../config/app'
import styles from './Wordmark.module.css'

/** App logo: the "P" mark plus the name, set in the display face. */
export function Wordmark() {
  return (
    <span className={styles.wordmark}>
      <svg className={styles.mark} viewBox="0 0 512 512" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M150 100H272A90 90 0 0 1 272 280H222V380H150ZM222 160V220H272A30 30 0 0 0 272 160Z"
        />
        <path d="M172 408H364L352 428H160Z" />
      </svg>
      <span className={styles.name}>{APP_NAME}</span>
    </span>
  )
}
