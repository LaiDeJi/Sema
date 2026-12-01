import type { LevelImpressionsRead, LevelRef, LevelSuggestion } from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { journalDate } from '../../lib/journal'
import { bareLevelLabel, qualifiedLevelLabel, type LevelLabelLanguage } from '../../lib/levels'
import { Button } from '../ui/button'

export interface AppliedLevel {
  /** The level before `改为 B2`; `撤销` restores exactly this. */
  from: LevelRef
  to: LevelRef
}

export interface LevelBandProps {
  read: LevelImpressionsRead
  locale: 'zh-CN' | 'en'
  /** One profile write is in flight; every level action is disabled. */
  busy: boolean
  /** Only a level applied from this card keeps a local undo. */
  applied: AppliedLevel | null
  onApply: (suggestion: LevelSuggestion) => void
  onUndo: () => void
  onDismiss: (suggestion: LevelSuggestion) => void
  onReview: () => void
}

/**
 * The band's level read (#29): the current level, the first analyses of the
 * last six essays within 90 days for today's framework, and at most one quiet
 * suggestion. The estimates are evidence, not a score: there is no average, no
 * progress bar, and no automatic write. Every action is an explicit click that
 * goes through `profile:update`; the journal itself is never touched.
 */
export function LevelBand({
  read,
  locale,
  busy,
  applied,
  onApply,
  onUndo,
  onDismiss,
  onReview
}: LevelBandProps): JSX.Element {
  const { t } = useTranslation()
  const language: LevelLabelLanguage = locale === 'zh-CN' ? 'zh' : 'en'
  const current = bareLevelLabel(read.framework, read.currentLevel.level, language)
  // Slots fill left to right: oldest impression first, newest last.
  const slots = [...read.impressions].reverse()
  const emptySlots = Math.max(0, 6 - slots.length)
  const levelLabel = (entry: {
    framework: LevelImpressionsRead['framework']
    level: string
  }): string => qualifiedLevelLabel(entry.framework, entry.level, language)
  const slotLabels = slots
    .map((entry) => `${journalDate(entry.at, locale)} · ${levelLabel(entry)}`)
    .join(locale === 'zh-CN' ? '；' : '; ')
  const showProgress =
    read.remaining > 0 && read.impressions.length < 5 && read.suggestion === null && !read.dismissed
  const suggestion = read.suggestion
  const evidence = suggestion
    ? levelLabel({ framework: suggestion.framework, level: suggestion.evidenceLevel })
    : ''
  const target = suggestion
    ? bareLevelLabel(suggestion.framework, suggestion.suggestedLevel, language)
    : ''
  const farther = suggestion !== null && suggestion.suggestedLevel !== suggestion.evidenceLevel

  return (
    <div className="mt-3 border-t border-line/70 pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[11px] text-ink-2">
          <span className="text-micro tracking-[0.02em] text-ink-3">
            {t('journal.levelBandLabel')}
          </span>
          <span className="mx-1.5 text-ink-3" aria-hidden="true">
            ·
          </span>
          <span>{t('journal.levelCurrent', { level: current })}</span>
        </p>
        {showProgress && (
          <p className="text-micro tabular-nums text-ink-3">
            {t('journal.levelProgress', { n: read.remaining })}
          </p>
        )}
      </div>

      <div
        role="list"
        aria-label={
          slots.length === 0
            ? t('journal.levelSlotsEmpty')
            : t('journal.levelSlotsAria', { levels: slotLabels })
        }
        className="mt-2 grid grid-cols-6 gap-2 max-[700px]:grid-cols-3"
      >
        {slots.map((entry) => (
          <span
            key={entry.eventId}
            role="listitem"
            data-level-slot="filled"
            title={t('journal.levelSlotTitle', {
              date: journalDate(entry.at, locale),
              level: levelLabel(entry)
            })}
            className="flex h-6 min-w-0 items-center justify-center truncate rounded-token border border-line bg-card px-1 text-[9.5px] tabular-nums text-ink-2"
          >
            {levelLabel(entry)}
          </span>
        ))}
        {Array.from({ length: emptySlots }, (_, index) => (
          <span
            key={`empty-${index}`}
            data-level-slot="empty"
            aria-hidden="true"
            className="h-6 rounded-token border border-dashed border-line-strong"
          />
        ))}
      </div>

      {applied !== null ? (
        <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="text-[11px] text-ink-2">
            {t('journal.levelApplied', {
              level: bareLevelLabel(applied.to.framework, applied.to.level, language)
            })}
          </p>
          <button
            type="button"
            disabled={busy}
            className="rounded px-1 py-0.5 text-[11px] text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={onUndo}
          >
            {t('journal.levelUndo')}
          </button>
        </div>
      ) : suggestion !== null ? (
        <div className="mt-3 rounded-token border border-line bg-panel/60 px-3.5 py-3">
          <p className="text-caption leading-[1.8] text-ink-2">
            {t('journal.levelSuggestionEvidence', {
              count: suggestion.count,
              evidence,
              current
            })}
          </p>
          {farther && (
            <p className="mt-1 text-micro leading-[1.7] text-ink-3">
              {t('journal.levelSuggestionFarther')}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy} onClick={() => onApply(suggestion)}>
              {t('journal.levelSuggestionApply', { level: target })}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDismiss(suggestion)}>
              {t('journal.levelSuggestionKeep')}
            </Button>
          </div>
          <p className="mt-2 text-micro leading-[1.65] text-ink-3">
            {t('journal.levelSuggestionNote')}
          </p>
        </div>
      ) : read.dismissed ? (
        <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="text-[11px] leading-[1.7] text-ink-3">
            {t('journal.levelSuggestionDismissed')}
          </p>
          <button
            type="button"
            disabled={busy}
            className="rounded px-1 py-0.5 text-[11px] text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={onReview}
          >
            {t('journal.levelSuggestionReview')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
