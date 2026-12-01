import type { JSX, ReactNode } from 'react'

export interface PageSurfaceProps {
  children: ReactNode
}

/** The scrolling column every non-studio surface opens with. */
export function PageSurface({ children }: PageSurfaceProps): JSX.Element {
  return (
    <div className="quiet-scroll min-h-0 flex-1 overflow-auto overscroll-contain bg-desk">
      <div className="mx-auto w-full max-w-[780px] px-9 pb-20 pt-[38px] max-[760px]:px-5 max-[760px]:pt-[30px]">
        {children}
      </div>
    </div>
  )
}

export interface PageHeaderProps {
  title: string
  sub: string
  /** One primary action; Settings is the documented exception. */
  action?: ReactNode
}

/** 22px title, 12px sub — the shared page-header template (#2). */
export function PageHeader({ title, sub, action }: PageHeaderProps): JSX.Element {
  return (
    <header className="mb-7 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="mb-1.5 text-[22px] font-medium tracking-[-0.005em] text-balance">{title}</h1>
        <p className="text-caption leading-[1.7] text-ink-3">{sub}</p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  )
}
