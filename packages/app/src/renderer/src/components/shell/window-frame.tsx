import type { JSX, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/utils'

export interface RailToggle {
  collapsed: boolean
  onToggle: () => void
}

export interface WindowFrameProps {
  children: ReactNode
  /** Present on the shell; onboarding keeps the same drag strip without a rail. */
  rail?: RailToggle
}

/** The Paper-colored drag strip under the native macOS traffic lights. */
export function TitleBar({ rail }: { rail?: RailToggle }): JSX.Element {
  const { t } = useTranslation()
  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent)
  const label = rail?.collapsed ? t('shell.expandRail') : t('shell.collapseRail')

  return (
    <header
      data-title-bar=""
      className="window-drag flex h-10 shrink-0 items-center border-b border-line bg-bar pe-3"
      style={{ paddingInlineStart: isMac ? 82 : 12 }}
    >
      {rail && (
        <button
          type="button"
          aria-label={label}
          title={label}
          aria-expanded={!rail.collapsed}
          className="window-no-drag grid h-7 w-7 shrink-0 place-items-center rounded-token text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          onClick={rail.onToggle}
        >
          <CollapseIcon collapsed={rail.collapsed} />
        </button>
      )}
    </header>
  )
}

function CollapseIcon({ collapsed }: { collapsed: boolean }): JSX.Element {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="14" height="14" rx="2" />
      <path d="M8 3v14" />
      {collapsed ? <path d="m12 7-3 3 3 3" /> : <path d="m9 7 3 3-3 3" />}
    </svg>
  )
}

/** The one window frame: drag strip above the shell or onboarding screen. */
export function WindowFrame({ children, rail }: WindowFrameProps): JSX.Element {
  return (
    <div className={cn('flex h-full min-h-0 flex-col bg-desk')}>
      <TitleBar {...(rail ? { rail } : {})} />
      <div className="flex min-h-0 flex-1">{children}</div>
    </div>
  )
}
