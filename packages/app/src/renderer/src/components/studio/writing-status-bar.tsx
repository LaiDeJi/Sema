import type { LanguageId, TargetUnit } from '@sema/shared'
import { useTranslation } from 'react-i18next'
import type { JSX } from 'react'
import { unitLabel, type DocumentGate } from '../../lib/documents'

export interface WritingStatusBarProps {
  wordCount: number
  targetWords: number
  unit: TargetUnit
  targetLanguage: LanguageId
  /** `practice` shows progress against the minimum; `free` shows a plain count. */
  kind: 'free' | 'practice'
  /** Below the practice minimum: explain the disabled feedback action. */
  blocked?: DocumentGate | null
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
  kind,
  blocked = null
}: WritingStatusBarProps): JSX.Element {
  const { t } = useTranslation()
  const label = unitLabel(t, targetLanguage, unit, wordCount)
  const targetUnit = unitLabel(t, targetLanguage, unit, targetWords)
  const countLabel =
    kind === 'practice'
      ? t('writingStatus.progress', { count: wordCount, target: targetWords, unit: label })
      : t('writingStatus.count', { count: wordCount, unit: label })

  return (
    <footer
      aria-label={t('writingStatus.label')}
      data-footer="writing"
      className="flex h-[var(--chrome-footer)] shrink-0 items-center gap-3 border-t border-line bg-card px-4 max-[760px]:px-2.5"
    >
      <span className="shrink-0 text-label tabular-nums text-ink-2">{countLabel}</span>
      {blocked && (
        <span className="min-w-0 truncate text-micro text-ink-3">
          {t('inspector.blocked', {
            target: blocked.minimum,
            unit: targetUnit,
            remaining: blocked.remaining
          })}
        </span>
      )}
    </footer>
  )
}
