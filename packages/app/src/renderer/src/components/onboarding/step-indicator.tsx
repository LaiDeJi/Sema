import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

export interface StepIndicatorProps {
  current: 1 | 2
}

/** `1 模型 → 2 档案`, shared by the two onboarding screens. */
export function StepIndicator({ current }: StepIndicatorProps): JSX.Element {
  const { t } = useTranslation()

  return (
    <div
      role="group"
      className="mb-6 flex items-center gap-2.5 text-[11px] text-ink-3"
      aria-label={t('onboarding.stepsAria')}
    >
      <span
        className={current === 1 ? 'font-medium text-ink' : undefined}
        aria-current={current === 1 ? 'step' : undefined}
      >
        1 {t('onboarding.stepModel')}
      </span>
      <span aria-hidden="true">→</span>
      <span
        className={current === 2 ? 'font-medium text-ink' : undefined}
        aria-current={current === 2 ? 'step' : undefined}
      >
        2 {t('onboarding.stepProfile')}
      </span>
    </div>
  )
}
