import {
  proseAttributes,
  type JournalExclusionOutcome,
  type JournalIssueRow,
  type LanguageId,
  type RunFailureKind,
  type SecondOpinionState
} from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { journalDate, shortVersionId } from '../../lib/journal'
import { Button } from '../ui/button'

export interface JournalRowProps {
  row: JournalIssueRow
  /** The profile's L1, for the explanation and category. */
  l1: LanguageId
  /** The profile's target language, for quotes, fixes, and the source sentence. */
  targetLanguage: LanguageId
  locale: string
  expanded: boolean
  sourceMissing: boolean
  openingSource: boolean
  copied: boolean
  /** This session's state for the row's one lightweight run, if any. */
  secondOpinion: SecondOpinionState | null
  /** A run is starting, or an exclusion/undo is being appended. */
  decisionBusy: boolean
  onToggle: () => void
  onOpenSource: () => void
  onPracticeCategory: () => void
  onCopyFix: () => void
  onStartSecondOpinion: () => void
  onCancelSecondOpinion: () => void
  /** A failed second opinion can hand off to Settings › connection. */
  onCheckConnection: (kind?: RunFailureKind) => void
  /** `仍然排除` / `照样标记`; the outcome comes from the settled run. */
  onExclude: (outcome: JournalExclusionOutcome) => void
  /** `保留这条`: closes the prompt and writes nothing. */
  onKeep: () => void
  /** `撤销排除`: one append-only undo, no call and no re-ask. */
  onUnexclude: () => void
}

/**
 * One ledger row. Collapsed: date · category · struck quote → fix · source
 * document/kind/version with 打开原文. Expanded adds the L1 explanation, the
 * immutable source sentence with the error span marked, 练这一类 and 复制改法.
 *
 * A false-positive decision starts one status-only second opinion in the same
 * row (#25). The user's 仍然排除 / 保留这条 is final; an unavailable run offers
 * 照样标记 and never blocks the row. Excluded rows stay visible with their
 * badge, recorded opinion, and 撤销排除.
 */
export function JournalRow({
  row,
  l1,
  targetLanguage,
  locale,
  expanded,
  sourceMissing,
  openingSource,
  copied,
  secondOpinion,
  decisionBusy,
  onToggle,
  onOpenSource,
  onPracticeCategory,
  onCopyFix,
  onStartSecondOpinion,
  onCancelSecondOpinion,
  onCheckConnection,
  onExclude,
  onKeep,
  onUnexclude
}: JournalRowProps): JSX.Element {
  const { t } = useTranslation()
  const kind = row.documentKind === 'practice' ? t('doc.practice') : t('doc.free')
  const version =
    row.documentVersionLabel ??
    t('journal.versionShort', { id: shortVersionId(row.documentVersionId) })
  const before = row.sentence.slice(0, row.targetStart)
  const marked = row.sentence.slice(row.targetStart, row.targetEnd)
  const after = row.sentence.slice(row.targetEnd)
  const target = proseAttributes(targetLanguage)
  const l1Attrs = proseAttributes(l1)

  const outcomeText =
    secondOpinion?.outcome === 'agreed'
      ? t('journal.modelAgreed')
      : secondOpinion?.outcome === 'disagreed'
        ? t('journal.modelDisagreed')
        : secondOpinion?.outcome === 'unavailable'
          ? t('journal.modelUnavailable')
          : null

  function opinionActions(outcome: JournalExclusionOutcome): JSX.Element {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={decisionBusy}
          onClick={() => onExclude(outcome)}
        >
          {outcome === 'unavailable' ? t('journal.excludeUnavailable') : t('journal.excludeAnyway')}
        </Button>
        <Button variant="ghost" size="sm" disabled={decisionBusy} onClick={onKeep}>
          {t('journal.keepRecord')}
        </Button>
      </div>
    )
  }

  function secondOpinionPanel(): JSX.Element | null {
    if (row.excluded || !expanded) return null

    if (secondOpinion === null) {
      return (
        <div className="mt-3">
          <Button
            variant="outline"
            size="sm"
            disabled={decisionBusy}
            onClick={onStartSecondOpinion}
          >
            {t('journal.flagFalsePositive')}
          </Button>
        </div>
      )
    }

    if (secondOpinion.status === 'running') {
      return (
        <div className="mt-3 border-t border-dashed border-line-strong pt-2.5">
          <p className="text-[11.5px] text-ink-2">{t('journal.secondOpinionRunning')}</p>
          {secondOpinion.slow && (
            <p className="mt-1 text-[10.5px] text-ink-3">{t('feedback.slow')}</p>
          )}
          <span aria-hidden="true" className="mt-2 block h-0.5 w-full bg-line-strong" />
          <div className="mt-2">
            <Button variant="ghost" size="sm" onClick={onCancelSecondOpinion}>
              {t('feedback.cancel')}
            </Button>
          </div>
        </div>
      )
    }

    if (secondOpinion.status === 'cancelled') {
      return (
        <div className="mt-3 border-t border-dashed border-line-strong pt-2.5">
          <p className="text-[11.5px] text-ink-3">{t('feedback.cancelled')}</p>
          <div className="mt-2">
            <Button variant="outline" size="sm" onClick={onStartSecondOpinion}>
              {t('journal.flagFalsePositive')}
            </Button>
          </div>
        </div>
      )
    }

    if (secondOpinion.outcome === 'unavailable') {
      return (
        <div className="mt-3 border-s-2 border-feedback ps-2.5">
          <p className="text-[11.5px] leading-[1.7] text-feedback">
            {t('journal.modelUnavailable')}
          </p>
          {opinionActions('unavailable')}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="rounded px-1 py-0.5 text-[10.5px] text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              onClick={onStartSecondOpinion}
            >
              {t('feedback.retry')}
            </button>
            {secondOpinion.failure && (
              <button
                type="button"
                className="rounded px-1 py-0.5 text-[10.5px] text-accent underline underline-offset-2 hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                onClick={() => onCheckConnection(secondOpinion.failure?.kind)}
              >
                {t('feedback.checkConnection')}
              </button>
            )}
          </div>
        </div>
      )
    }

    return (
      <div className="mt-3 border-s-2 border-line-strong ps-2.5">
        <p className="text-[11.5px] leading-[1.7] text-ink">{outcomeText}</p>
        {secondOpinion.outcome === 'disagreed' && secondOpinion.reasonL1 !== null && (
          <p
            {...proseAttributes(l1)}
            className="prose-script mt-1 text-[11.5px] leading-[1.75] text-ink-3"
          >
            {secondOpinion.reasonL1}
          </p>
        )}
        {secondOpinion.outcome !== null && opinionActions(secondOpinion.outcome)}
      </div>
    )
  }

  function recordedOpinion(): JSX.Element | null {
    if (!row.excluded || row.exclusion === null) return null
    const { outcome, reasonL1 } = row.exclusion
    const text =
      outcome === 'agreed'
        ? t('journal.modelAgreed')
        : outcome === 'disagreed'
          ? t('journal.modelDisagreed')
          : t('journal.modelUnavailable')

    return (
      <span className="mt-1 block text-[10.5px] leading-[1.7] text-ink-3">
        <span className={outcome === 'unavailable' ? 'text-feedback' : undefined}>{text}</span>
        {outcome === 'disagreed' && reasonL1 !== null && (
          <>
            {' '}
            <span {...proseAttributes(l1)} className="prose-script">
              {reasonL1}
            </span>
          </>
        )}
      </span>
    )
  }

  return (
    <li
      className={`rounded-token border px-4 py-3 transition-colors ${
        expanded ? 'border-line-strong bg-card' : 'border-line bg-card/60'
      }`}
    >
      <div className="flex items-start gap-4">
        <button
          type="button"
          aria-expanded={expanded}
          className="min-w-0 flex-1 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          onClick={onToggle}
        >
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-[10.5px] tabular-nums text-ink-3">
              {journalDate(row.filedAt, locale)}
            </span>
            <span {...l1Attrs} className="prose-script text-[10.5px] tracking-[0.02em] text-ink-3">
              {row.category}
            </span>
            {row.practiceCount > 0 && (
              <>
                <span aria-hidden="true" className="text-[10.5px] text-ink-3">
                  ·
                </span>
                <span className="text-[9.5px] tabular-nums text-ink-3">
                  {t('journal.practiceCount', { count: row.practiceCount })}
                </span>
              </>
            )}
            {row.excluded && (
              <span className="rounded-full border border-line px-1.5 py-px text-[9.5px] text-ink-3">
                {t('journal.excluded')}
              </span>
            )}
          </span>

          <span className="mt-1 block text-[12.5px] leading-[1.7] break-words">
            <span
              {...target}
              className="prose-script text-ink-3 line-through decoration-feedback-line"
            >
              {row.quote}
            </span>
            <span aria-hidden="true" className="px-1.5 text-ink-3">
              →
            </span>
            <span {...target} className="prose-script prose-fix">
              {row.suggestedFix}
            </span>
          </span>
        </button>
      </div>

      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-[10.5px] text-ink-3">
        <span {...target} className="prose-script min-w-0 max-w-full truncate">
          {row.documentTitle}
        </span>
        <span aria-hidden="true">·</span>
        <span>{kind}</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{version}</span>
        <span className="ms-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={openingSource}
            className="rounded px-1 py-0.5 text-[10.5px] text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-60"
            onClick={onOpenSource}
          >
            {openingSource ? t('journal.openingSource') : t('journal.openSource')}
          </button>
          {row.excluded && (
            <button
              type="button"
              disabled={decisionBusy}
              className="rounded px-1 py-0.5 text-[10.5px] text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-60"
              onClick={onUnexclude}
            >
              {t('journal.undoExclusion')}
            </button>
          )}
        </span>
      </p>

      {recordedOpinion()}

      {sourceMissing && (
        <p className="mt-1.5 border-s-2 border-line-strong ps-2 text-[10.5px] text-ink-3">
          {t('journal.sourceMissing')}
        </p>
      )}

      {expanded && (
        <div className="mt-2.5 border-t border-dashed border-line-strong pt-2.5">
          <p {...l1Attrs} className="prose-script text-[12px] leading-[1.8] text-ink-2">
            {row.explanationL1}
          </p>
          <p {...target} className="prose-script mt-2 text-[12.5px] leading-[1.8] text-ink-2">
            {before}
            <mark className="rounded-[2px] bg-feedback-soft text-ink underline decoration-feedback decoration-[1.5px] underline-offset-2">
              {marked}
            </mark>
            {after}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={onPracticeCategory}>
              {t('journal.practiceCategory')}
            </Button>
            <Button variant="ghost" size="sm" onClick={onCopyFix}>
              {copied ? t('journal.copied') : t('journal.copyFix')}
            </Button>
          </div>
          {secondOpinionPanel()}
        </div>
      )}
    </li>
  )
}
