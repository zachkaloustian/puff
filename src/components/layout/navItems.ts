import type { ComponentType, SVGProps } from 'react'
import { IconCrew, IconHistory, IconHome, IconProfile } from '../icons/icons'

export type NavItem = {
  to: string
  label: string
  icon: ComponentType<SVGProps<SVGSVGElement>>
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Home', icon: IconHome },
  { to: '/crew', label: 'Crew', icon: IconCrew },
  { to: '/history', label: 'History', icon: IconHistory },
  { to: '/profile', label: 'Profile', icon: IconProfile },
]
