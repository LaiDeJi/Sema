import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../ui/button'

export function TopBar(): JSX.Element {
  const { t } = useTranslation()

  return (
    <header className="flex h-[54px] shrink-0 items-center gap-3 border-b border-line bg-bar px-[18px] max-[760px]:gap-2 max-[760px]:px-3">
      <div className="flex min-w-0 items-baseline gap-[10px]">
        <span className="text-[17px] italic">Sema</span>
        <span className="text-ink-3 opacity-55" aria-hidden="true">
          /
        </span>
        <span className="truncate text-[13px] text-ink-2 max-[760px]:hidden">A Late Latte</span>
        <span className="rounded-full border border-line-strong px-2 py-[2px] text-[10.5px] text-ink-3 max-[760px]:hidden">
          {t('doc.practice')}
        </span>
      </div>

      <div className="ms-auto flex items-center gap-[10px]">
        <span className="text-[11px] tracking-[0.02em] text-ink-3 tabular-nums max-[760px]:hidden">
          {t('level.self', { level: 'B1' })}
        </span>
        <Button disabled title="Coming with the feedback feature">
          {t('actions.getFeedback')}
        </Button>
      </div>
    </header>
  )
}
