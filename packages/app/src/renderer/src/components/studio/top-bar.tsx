import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../ui/button'

export interface TopBarProps {
  /** Review mode adds `回到写作`; #21 supplies the review state. */
  reviewing?: boolean
  onBackToWriting?: () => void
}

/**
 * The studio's own 54px document bar: document identity and studio actions.
 * Level and the connection stay in the rail's foot card.
 */
export function TopBar({ reviewing = false, onBackToWriting }: TopBarProps): JSX.Element {
  const { t } = useTranslation()

  return (
    <header className="flex h-[54px] shrink-0 items-center gap-3 border-b border-line bg-bar px-[18px] max-[760px]:gap-2 max-[760px]:px-3">
      <div className="flex min-w-0 items-baseline gap-[9px]">
        <span className="shrink-0 text-[13px] text-ink-2">{t('doc.practice')}</span>
        <span className="shrink-0 text-ink-3 opacity-55" aria-hidden="true">
          /
        </span>
        <span className="truncate text-[13px] text-ink-2 max-[760px]:hidden">A Late Latte</span>
        <span className="shrink-0 rounded-full border border-line-strong px-2 py-[2px] text-[10.5px] text-ink-3 max-[760px]:hidden">
          {t('doc.practice')}
        </span>
      </div>

      <div className="ms-auto flex shrink-0 items-center gap-[10px]">
        {reviewing && (
          <Button variant="outline" size="sm" onClick={onBackToWriting}>
            {t('actions.backToWriting')}
          </Button>
        )}
        <Button disabled title={t('shell.comingSoon')}>
          {t('actions.getFeedback')}
        </Button>
      </div>
    </header>
  )
}
