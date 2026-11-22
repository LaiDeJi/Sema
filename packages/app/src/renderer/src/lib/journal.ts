import type { JournalCategoryRow, JournalRange, JournalStats } from '@sema/shared'

export interface BandRows {
  rows: JournalCategoryRow[]
  other: { categories: number; count: number }
}

/**
 * The band's top six, plus the selected category when the filter points below
 * them. Showing the selection is what lets its row carry the pressed state;
 * the tail summary then counts only categories that are not on screen.
 */
export function bandRows(
  stats: Pick<JournalStats, 'categories' | 'other'>,
  selected: string | null,
  limit = 6
): BandRows {
  const visible = stats.categories.slice(0, limit)
  if (!selected || visible.some((row) => row.category === selected)) {
    return { rows: visible, other: stats.other }
  }

  const promoted = stats.categories.find((row) => row.category === selected)
  if (!promoted) return { rows: visible, other: stats.other }

  return {
    rows: [...visible, promoted],
    other: {
      categories: Math.max(0, stats.other.categories - 1),
      count: Math.max(0, stats.other.count - promoted.count)
    }
  }
}

/** One locale key for the range control, the band meta, and the filter line. */
export function journalRangeKey(range: JournalRange): string {
  return range === '8w'
    ? 'journal.range8w'
    : range === '6m'
      ? 'journal.range6m'
      : 'journal.rangeAll'
}

/** One locale's medium date, e.g. `2026年11月20日` or `Nov 20, 2026`. */
export function journalDate(iso: string, locale: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(date)
}

/** `按时间` group header: a local calendar month, year included. */
export function monthGroupLabel(year: number, month: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(
    new Date(year, month - 1, 1)
  )
}

/**
 * A bucket's short label for the row's accessible name: `11月16日` for a week,
 * `2026年11月` for a month. Bars themselves stay `aria-hidden`.
 */
export function bucketLabel(
  key: string,
  startIso: string,
  range: JournalRange,
  locale: string
): string {
  if (range === '8w') {
    const date = new Date(startIso)
    if (Number.isNaN(date.getTime())) return key
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date)
  }
  const [year, month] = key.split('-').map(Number)
  if (!year || !month) return key
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short' }).format(
    new Date(year, month - 1, 1)
  )
}

/** A compact fallback for a version whose document is gone. */
export function shortVersionId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id
}
