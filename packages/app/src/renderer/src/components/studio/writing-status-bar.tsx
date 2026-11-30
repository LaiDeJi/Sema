import type { LanguageId, TargetUnit } from '@sema/shared'
import { useTranslation } from 'react-i18next'
import type { JSX } from 'react'
import { unitLabel, type DocumentGate } from '../../lib/documents'
import { Button } from '../ui/button'

export interface WritingStatusBarProps {
  wordCount: number
  targetWords: number
  unit: TargetUnit
  targetLanguage: LanguageId
  /** `practice` shows progress against the minimum; `free` shows a plain count. */
  kind: 'free' | 'practice'
  /** Below the practice minimum: explain the disabled feedback action. */
  blocked?: DocumentGate | null
  /** A run streams: both workspace actions are disabled until it settles. */
  running?: boolean
  onCheckErrors: () => void
  onImproveToGoalLevel: () => void
}

/**
 * The writing surface's fixed footer: the count (and the practice minimum),
 * plus the two actions this workspace owns. Model and effort configuration
 * live in Settings and are one app-wide default for every profile.
 *
 * The count gives way first at narrow widths; the blocked line and the
 * workspace actions stay readable.
 */
export function WritingStatusBar({
  wordCount,
  targetWords,
  unit,
  targetLanguage,
  kind,
  blocked = null,
  running = false,
  onCheckErrors,
  onImproveToGoalLevel
}: WritingStatusBarProps): JSX.Element {
  const { t } = useTranslation()
  const label = unitLabel(t, targetLanguage, unit, wordCount)
  const targetUnit = unitLabel(t, targetLanguage, unit, targetWords)
  const countLabel =
    kind === 'practice'
      ? t('writingStatus.progress', { count: wordCount, target: targetWords, unit: label })
      : t('writingStatus.count', { count: wordCount, unit: label })
  const disabled = running || blocked !== null

  return (
    <footer
      aria-label={t('writingStatus.label')}
      data-footer="writing"
      className="flex h-[var(--chrome-footer)] shrink-0 items-center gap-2 border-t border-line bg-card px-4 max-[760px]:px-2.5"
    >
      <span className="min-w-0 shrink-[3] truncate text-label tabular-nums text-ink-2">
        {countLabel}
      </span>
      {blocked && (
        <span className="min-w-0 truncate text-micro text-ink-3">
          {t('inspector.blocked', {
            target: blocked.minimum,
            unit: targetUnit,
            remaining: blocked.remaining
          })}
        </span>
      )}
      <div className="ms-auto flex shrink-0 items-center gap-2">
        <Button
          data-secondary-action=""
          variant="outline"
          disabled={disabled}
          onClick={onImproveToGoalLevel}
        >
          {t('feedback.improve')}
        </Button>
        <Button data-primary-action="" disabled={disabled} onClick={onCheckErrors}>
          {t('actions.getFeedback')}
        </Button>
      </div>
    </footer>
  )
}
