import { proseAttributes, type JournalIssueRow, type LanguageId } from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { journalDate, shortVersionId } from '../../lib/journal'
import { Button } from '../ui/button'

export interface JournalRowProps {
  row: JournalIssueRow
  /** The profile's L1, for the explanation and source sentence. */
  l1: LanguageId
  locale: string
  expanded: boolean
  sourceMissing: boolean
  openingSource: boolean
  copied: boolean
  onToggle: () => void
  onOpenSource: () => void
  onPracticeCategory: () => void
  onCopyFix: () => void
}

/**
 * One ledger row. Collapsed: date · category · struck quote → fix · source
 * document/kind/version with 打开原文. Expanded adds the L1 explanation, the
 * immutable source sentence with the error span marked, 练这一类 and 复制改法.
 * Excluded rows stay visible with a quiet badge; their actions arrive with #25.
 */
export function JournalRow({
  row,
  l1,
  locale,
  expanded,
  sourceMissing,
  openingSource,
  copied,
  onToggle,
  onOpenSource,
  onPracticeCategory,
  onCopyFix
}: JournalRowProps): JSX.Element {
  const { t } = useTranslation()
  const kind = row.documentKind === 'practice' ? t('doc.practice') : t('doc.free')
  const version =
    row.documentVersionLabel ??
    t('journal.versionShort', { id: shortVersionId(row.documentVersionId) })
  const before = row.sentence.slice(0, row.targetStart)
  const marked = row.sentence.slice(row.targetStart, row.targetEnd)
  const after = row.sentence.slice(row.targetEnd)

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
            <span className="text-[10.5px] tracking-[0.02em] text-ink-3">{row.category}</span>
            {row.practiceCount > 0 && (
              <span className="text-[9.5px] tabular-nums text-ink-3">
                {t('journal.practiceCount', { count: row.practiceCount })}
              </span>
            )}
            {row.excluded && (
              <span className="rounded-full border border-line px-1.5 py-px text-[9.5px] text-ink-3">
                {t('journal.excluded')}
              </span>
            )}
          </span>

          <span className="mt-1 block text-[12.5px] leading-[1.7] break-words">
            <span className="text-ink-3 line-through decoration-feedback-line">{row.quote}</span>
            <span aria-hidden="true" className="px-1.5 text-ink-3">
              →
            </span>
            <span className="prose-fix">{row.suggestedFix}</span>
          </span>
        </button>
      </div>

      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-[10.5px] text-ink-3">
        <span className="min-w-0 max-w-full truncate">{row.documentTitle}</span>
        <span aria-hidden="true">·</span>
        <span>{kind}</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{version}</span>
        <button
          type="button"
          disabled={openingSource}
          className="ms-auto rounded px-1 py-0.5 text-[10.5px] text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-60"
          onClick={onOpenSource}
        >
          {openingSource ? t('journal.openingSource') : t('journal.openSource')}
        </button>
      </p>

      {sourceMissing && (
        <p className="mt-1.5 border-s-2 border-line-strong ps-2 text-[10.5px] text-ink-3">
          {t('journal.sourceMissing')}
        </p>
      )}

      {expanded && (
        <div className="mt-2.5 border-t border-dashed border-line-strong pt-2.5">
          <p {...proseAttributes(l1)} className="prose-script text-[12px] leading-[1.8] text-ink-2">
            {row.explanationL1}
          </p>
          <p
            {...proseAttributes(l1)}
            className="prose-script mt-2 text-[12.5px] leading-[1.8] text-ink-2"
          >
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
        </div>
      )}
    </li>
  )
}
