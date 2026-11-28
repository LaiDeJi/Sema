import type { JSX } from 'react'

export type StudioIconName =
  'versions' | 'version' | 'readOnly' | 'writing' | 'feedback' | 'newDocument'

const ICON_PROPS = {
  width: 16,
  height: 16,
  viewBox: '0 0 14 14',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.3,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true
} as const

/**
 * The studio's one line-icon set, drawn at the rail's 16px/1.3 stroke. Icons are
 * decorative: the menu row's text is the accessible name.
 */
export function StudioIcon({
  name,
  className
}: {
  name: StudioIconName
  className?: string
}): JSX.Element {
  switch (name) {
    case 'versions':
      return (
        <svg {...ICON_PROPS} className={className}>
          <path d="M2.4 7a4.6 4.6 0 1 0 1.4-3.3" />
          <path d="M2.2 3.4v2.8H5" />
          <path d="M7 4.5v2.9l1.9 1.1" />
        </svg>
      )
    case 'version':
      return (
        <svg {...ICON_PROPS} className={className}>
          <circle cx="7" cy="7" r="4.7" />
          <path d="M7 4.3v2.9l1.9 1.2" />
        </svg>
      )
    case 'readOnly':
      return (
        <svg {...ICON_PROPS} className={className}>
          <rect x="3.2" y="6" width="7.6" height="5.5" rx="1.2" />
          <path d="M4.9 6V4.6a2.1 2.1 0 0 1 4.2 0V6" />
        </svg>
      )
    case 'writing':
      return (
        <svg {...ICON_PROPS} className={className}>
          <path d="M11.4 2.6 12 3.2 4.9 10.3l-2.2.4.4-2.2 8.3-5.9Z" />
          <path d="m10.2 3.8 1.1 1.1" />
        </svg>
      )
    case 'feedback':
      return (
        <svg {...ICON_PROPS} className={className}>
          <circle cx="7" cy="7" r="4.8" />
          <path d="m4.6 7.1 1.6 1.6 3.1-3.3" />
        </svg>
      )
    case 'newDocument':
      return (
        <svg {...ICON_PROPS} className={className}>
          <path d="M3.2 1.9h4.3l3.3 3.3v6.9H3.2z" />
          <path d="M7.5 1.9v3.3h3.3" />
          <path d="M7 7v3.2M5.4 8.6h3.2" />
        </svg>
      )
  }
}
