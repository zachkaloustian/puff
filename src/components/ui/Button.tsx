import type { ButtonHTMLAttributes } from 'react'
import { Link, type LinkProps } from 'react-router'
import styles from './Button.module.css'

type Variant = 'primary' | 'ghost'

type StyleProps = {
  variant?: Variant
  /** `lg` is the thumb-sized primary action (56px tall). */
  size?: 'md' | 'lg'
  /** Stretch to the full width of the container. */
  block?: boolean
}

function classes({ variant = 'primary', size = 'md', block = false }: StyleProps, className?: string) {
  return [styles.button, styles[variant], styles[size], block && styles.block, className]
    .filter(Boolean)
    .join(' ')
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & StyleProps

export function Button({ variant, size, block, className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={classes({ variant, size, block }, className)} {...props} />
}

type ButtonLinkProps = LinkProps & StyleProps

/** A router link that looks like a button. */
export function ButtonLink({ variant, size, block, className, ...props }: ButtonLinkProps) {
  return <Link className={classes({ variant, size, block }, className)} {...props} />
}
