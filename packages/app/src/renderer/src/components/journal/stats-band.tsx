import { proseAttributes, type LanguageId } from '@sema/shared'
import type {
  JournalRange,
  JournalStats,
  LevelImpressionsRead,
  LevelSuggestion
} from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { copyLanguageFor } from '../../lib/languages'
import { bandRows, bucketLabel, journalRangeKey } from '../../lib/journal'
import { LevelBand, type AppliedLevel } from './level-band'

export interface StatsBandProps {
  range: JournalRange
  /** The profile's L1: category names are model content. */
  l1: LanguageId
  stats: JournalStats
  selectedCategory: string | null
  /** A row click sets the filter; clicking the pressed row clears it. */
  onSelectCategory: (category: string | null) => void
  /** The current level, six evidence slots, suggestion, and dismissal (#29). */
  levelRead: LevelImpressionsRead | null
  levelBusy: boolean
  appliedLevel: AppliedLevel | null
  onApplyLevel: (suggestion: LevelSuggestion) => void
  onUndoLevel: () => void
  onDismissLevel: (suggestion: LevelSuggestion) => void
  onReviewLevel: () => void
}

const BAR_HEIGHT = 18
const BAR_MIN = 1

/**
 * The band is the canonical read, not a chart beside it: ranked exact
 * categories, tabular counts, one 6px bar per local week/month on a shared
 * scale. No SVG, canvas, chart library, or category hues. Each row is a button
 * whose accessible name carries every bucket count; the bars are aria-hidden.
 */
export function StatsBand({
  range,
  l1,
  stats,
  selectedCategory,
  onSelectCategory,
  levelRead,
  levelBusy,
  appliedLevel,
  onApplyLevel,
  onUndoLevel,
  onDismissLevel,
  onReviewLevel
}: StatsBandProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const locale = copyLanguageFor(i18n.language)
  const copy = bandRows(stats, selectedCategory)
  // One scale for every row and bucket: the busiest category-bucket is full
  // height, so a low week is still visible beside a high one.
  const maxBucket = Math.max(1, ...stats.categories.flatMap((row) => row.bucketCounts))
  // The stats empty copy is for a profile with no issues and no reviews at all.
  // A profile whose issues are all excluded, or whose reviews found nothing,
  // still shows the honest range state below the level band.
  const emptyProfile =
    stats.totals.issues === 0 && stats.totals.excluded === 0 && stats.totals.reviews === 0
  const rangeLabel = t(journalRangeKey(range))
  const partialTitle = t(range === '8w' ? 'journal.partialWeekTitle' : 'journal.partialMonthTitle')

  return (
    <section
      aria-label={t('journal.statsLabel')}
      className="mb-8 rounded-token border border-line bg-card/50 px-5 py-4 max-[760px]:px-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-[13px] font-medium">{t('journal.statsTitle')}</h2>
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[10.5px] text-ink-3">
          <span className="tabular-nums">
            {t('journal.bandMeta', { range: rangeLabel, count: stats.reviews })}
          </span>
          {stats.rangeExcluded > 0 && (
            <span className="tabular-nums text-ink-3">
              · {t('journal.bandExcluded', { count: stats.rangeExcluded })}
            </span>
          )}
          {stats.buckets.some((bucket) => bucket.partial) && (
            <span
              title={partialTitle}
              className="rounded-full border border-dashed border-line-strong px-1.5 py-px text-[9.5px] text-ink-3"
            >
              {t('journal.partial')}
            </span>
          )}
        </p>
      </div>

      {levelRead !== null && (
        <LevelBand
          read={levelRead}
          locale={locale}
          busy={levelBusy}
          applied={appliedLevel}
          onApply={onApplyLevel}
          onUndo={onUndoLevel}
          onDismiss={onDismissLevel}
          onReview={onReviewLevel}
        />
      )}

      {emptyProfile ? (
        <div className="mt-4">
          <p className="text-[12px] leading-[1.8] text-ink-3">{t('journal.statsEmpty')}</p>
        </div>
      ) : copy.rows.length === 0 ? (
        <p className="mt-4 text-[12px] leading-[1.8] text-ink-3">{t('journal.rangeEmpty')}</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1.5 min-[700px]:grid-cols-2">
            {copy.rows.map((row) => {
              const selected = row.category === selectedCategory
              const buckets = row.bucketCounts
                .map((count, index) => {
                  const bucket = stats.buckets[index]
                  const label = bucket
                    ? bucketLabel(bucket.key, bucket.start, range, locale)
                    : String(index + 1)
                  return `${t('journal.bandBucket', { label, count })}`
                })
                .join(locale === 'zh-CN' ? '；' : '; ')

              return (
                <button
                  key={row.category}
                  type="button"
                  aria-pressed={selected}
                  aria-label={t('journal.bandRowAria', {
                    category: row.category,
                    count: row.count,
                    buckets
                  })}
                  className={`group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-token px-2 py-1.5 text-start transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                    selected ? 'bg-hover' : 'hover:bg-hover'
                  }`}
                  onClick={() => onSelectCategory(selected ? null : row.category)}
                >
                  <span
                    {...proseAttributes(l1)}
                    className="prose-script min-w-0 truncate text-[12px] text-ink-2 group-hover:text-ink"
                  >
                    {row.category}
                  </span>
                  <span className="text-[11px] tabular-nums text-ink-2">{row.count}</span>
                  <span
                    aria-hidden="true"
                    className="col-span-2 mt-0.5 flex h-[18px] w-full items-end gap-[3px]"
                  >
                    {row.bucketCounts.map((count, index) => {
                      const bucket = stats.buckets[index]
                      const partial = bucket?.partial === true
                      const height =
                        count === 0
                          ? BAR_MIN
                          : Math.max(2, Math.round((count / maxBucket) * BAR_HEIGHT))
                      return (
                        <span
                          key={bucket?.key ?? index}
                          title={
                            bucket
                              ? `${bucketLabel(bucket.key, bucket.start, range, locale)} · ${count}${
                                  partial ? ` · ${t('journal.partial')}` : ''
                                }`
                              : undefined
                          }
                          className={`min-w-[1px] max-w-[6px] flex-1 rounded-[1px] ${
                            partial ? 'bg-ink' : count === 0 ? 'bg-line' : 'bg-line-strong'
                          }`}
                          style={{ height }}
                        />
                      )
                    })}
                  </span>
                </button>
              )
            })}
          </div>

          {copy.other.categories > 0 && (
            <p className="mt-2 px-2 text-[10.5px] tabular-nums text-ink-3">
              {t('journal.bandOther', {
                count: copy.other.categories,
                entries: copy.other.count
              })}
            </p>
          )}
        </>
      )}

      <p className="mt-3 border-t border-line/70 pt-2 text-[10.5px] leading-[1.7] text-ink-3">
        {t('journal.bandNote')}
      </p>
    </section>
  )
}
