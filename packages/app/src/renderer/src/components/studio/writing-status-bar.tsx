import type { LanguageId, TargetUnit } from '@sema/shared'
import { useTranslation } from 'react-i18next'
import type { JSX } from 'react'
import { unitLabel } from '../../lib/documents'

export interface WritingStatusBarProps {
  wordCount: number
  targetWords: number
  unit: TargetUnit
  targetLanguage: LanguageId
  /** `practice` shows progress against the minimum; `free` shows a plain count. */
  kind: 'free' | 'practice'
}

/**
 * The writing surface's fixed footer: a quiet count (and the practice minimum)
 * that stays visible while the prose scrolls. Model and effort configuration
 * live in Settings and are one app-wide default for every profile.
 */
export function WritingStatusBar({
  wordCount,
  targetWords,
  unit,
  targetLanguage,
  kind
}: WritingStatusBarProps): JSX.Element {
  const { t } = useTranslation()
  const label = unitLabel(t, targetLanguage, unit, wordCount)
  const countLabel =
    kind === 'practice'
      ? t('writingStatus.progress', { count: wordCount, target: targetWords, unit: label })
      : t('writingStatus.count', { count: wordCount, unit: label })

  return (
    <footer
      aria-label={t('writingStatus.label')}
      data-footer="writing"
      className="flex h-[var(--chrome-footer)] shrink-0 items-center border-t border-line bg-card px-4 max-[760px]:px-2.5"
    >
      <span className="text-[11.5px] tabular-nums text-ink-2">{countLabel}</span>
    </footer>
  )
}
