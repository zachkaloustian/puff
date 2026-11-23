import type { HTMLAttributes } from 'react'
import styles from './Card.module.css'

type CardProps = HTMLAttributes<HTMLElement> & {
  /** `accent` adds the lime edge used for the week's headline card. */
  tone?: 'default' | 'accent'
  as?: 'section' | 'article' | 'div'
}

export function Card({ tone = 'default', as: Tag = 'section', className, ...props }: CardProps) {
  const cls = [styles.card, tone === 'accent' && styles.accent, className].filter(Boolean).join(' ')
  return <Tag className={cls} {...props} />
}
