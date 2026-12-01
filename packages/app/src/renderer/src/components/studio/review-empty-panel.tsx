import type { LanguageId, ReviewMode, TargetUnit } from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { unitLabel, type DocumentGate } from '../../lib/documents'
import { Button } from '../ui/button'

export interface ReviewEmptyPanelProps {
  mode: ReviewMode
  targetLanguage: LanguageId
  unit: TargetUnit
  /** Below the practice minimum: explain the disabled action, never run it. */
  blocked: DocumentGate | null
  /** The explicit check/generate action; a tab click never calls this itself. */
  onStart: () => void
}

/**
 * A review workspace with no saved result. Selecting 检查错误 or 目标水平示范
 * stays on that workspace instead of falling back to Writing, and the only
 * model call is the one the learner explicitly starts here.
 */
export function ReviewEmptyPanel({
  mode,
  targetLanguage,
  unit,
  blocked,
  onStart
}: ReviewEmptyPanelProps): JSX.Element {
  const { t } = useTranslation()
  const improvement = mode === 'improvement'
  const title = improvement
    ? t('feedback.emptyImprovementTitle')
    : t('feedback.emptyCorrectnessTitle')
  const body = improvement ? t('feedback.emptyImprovementBody') : t('feedback.emptyCorrectnessBody')

  return (
    <section
      aria-label={title}
      data-review-empty={mode}
      className="quiet-scroll grid min-h-0 flex-1 place-items-center overflow-y-auto px-6 py-10"
    >
      <div className="w-full max-w-[440px] rounded-token border border-dashed border-line-strong bg-card px-6 py-7 text-center">
        <p className="text-control font-medium text-ink">{title}</p>
        <p className="mt-2 text-[12.5px] leading-[1.8] text-ink-2">{body}</p>
        <div className="mt-5 flex flex-col items-center gap-2">
          <Button disabled={blocked !== null} onClick={onStart}>
            {improvement ? t('feedback.improve') : t('feedback.correctnessTitle')}
          </Button>
          {blocked && (
            <p className="text-micro text-ink-3">
              {t('inspector.blocked', {
                target: blocked.minimum,
                unit: unitLabel(t, targetLanguage, unit, blocked.minimum),
                remaining: blocked.remaining
              })}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
