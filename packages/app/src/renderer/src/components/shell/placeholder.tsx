import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

/** Honest stand-in until the surface ticket lands its internals. */
export function Placeholder(): JSX.Element {
  const { t } = useTranslation()

  return (
    <div className="rounded-token border border-dashed border-line-strong px-5 py-8 text-center text-[11.5px] leading-[1.7] text-ink-3">
      {t('shell.comingSoon')}
    </div>
  )
}
