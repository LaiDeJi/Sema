import { reviewModeOf, type Document, type DocumentKind, type DocumentVersion } from './documents'
import { invalidFeedbackFields } from './feedback-language'
import type { Issue } from './feedback'
import type { JournalEvent, JournalExclusionOutcome, JournalIssueEvent } from './journal'

/**
 * Read models for 错题本 (docs/design/journal-stats.md).
 *
 * Main reads `journal/events.jsonl` and runs these pure projections; the
 * renderer never aggregates. Stats reconstruct from the events alone, so
 * `index.db` is never required for correctness. Categories are exact trimmed
 * strings — never canonicalised, merged, or turned into a taxonomy here.
 */

/** A snapshot of the latest exclusion decision for one issue event. */
export interface JournalExclusionSnapshot {
  /** What the second-opinion run said; the user's decision is the event itself. */
  outcome: JournalExclusionOutcome | null
  reasonL1: string | null
  at: string
}

/** One ledger row: the immutable event snapshot plus read-time state. */
export interface JournalIssueRow {
  /** The `issue` event's id; the address `journal:resolveSource` uses. */
  eventId: string
  filedAt: string
  issueId: string
  category: string
  quote: string
  suggestedFix: string
  explanationL1: string
  /** The sentence as reviewed; never re-derived later. */
  sentence: string
  sentenceStart: number
  sentenceEnd: number
  /** The issue's span inside `sentence`. */
  targetStart: number
  targetEnd: number
  documentId: string
  documentVersionId: string
  /** `v1`, `v2`, … when main can still read the document; null after deletion. */
  documentVersionLabel: string | null
  documentTitle: string
  documentKind: DocumentKind
  /** Last decision wins; absent means not excluded. */
  excluded: boolean
  exclusion: JournalExclusionSnapshot | null
  /** `练过 n 次`: drill rounds that included this event (#28). 0 renders nothing. */
  practiceCount: number
}

export interface JournalTotals {
  /** All-time non-excluded issue events; the rail badge and header count. */
  issues: number
  /** All-time issue events whose last decision is `exclude`. */
  excluded: number
  /** All-time settled reviews: one `level` event per settle, including empty. */
  reviews: number
}

/** `近 8 周 / 近 6 个月 / 全部`: one range for the band and the list. */
export const JOURNAL_RANGES = ['8w', '6m', 'all'] as const
export type JournalRange = (typeof JOURNAL_RANGES)[number]

export function isJournalRange(value: unknown): value is JournalRange {
  return typeof value === 'string' && (JOURNAL_RANGES as readonly string[]).includes(value)
}

/** One local Monday-start week (8w) or calendar month (6m/all). */
export interface JournalBucket {
  /** `YYYY-MM-DD` for a week's Monday, `YYYY-MM` for a month. */
  key: string
  /** Inclusive local start, ISO. */
  start: string
  /** Exclusive local end, ISO. */
  end: string
  /** The current week/month: dark in the band and marked `未完整`. */
  partial: boolean
}

export interface JournalBucketCount extends JournalBucket {
  count: number
}

export interface JournalCategoryRow {
  /** The exact trimmed string the model wrote; never merged or renamed. */
  category: string
  count: number
  /** One count per bucket, aligned with `JournalBucketCount[]`. */
  bucketCounts: number[]
}

export interface JournalStats {
  range: JournalRange
  /** All-time header counts; unchanged by the range. */
  totals: JournalTotals
  /** Non-excluded issues inside the range. */
  rangeTotal: number
  /** Excluded records inside the range. */
  rangeExcluded: number
  /** Settled reviews inside the range: one per `level` event. */
  reviews: number
  buckets: JournalBucketCount[]
  /** Ranked exact categories over the whole range; the band shows the first six. */
  categories: JournalCategoryRow[]
  /** The categories and records beyond the top six. */
  other: { categories: number; count: number }
}

export interface JournalTopCategory {
  category: string
  count: number
}

export interface JournalTopCategories {
  categories: JournalTopCategory[]
}

export interface JournalMonthGroup {
  key: string
  kind: 'month'
  year: number
  /** 1-based calendar month, for `Intl.DateTimeFormat`. */
  month: number
  count: number
  rows: JournalIssueRow[]
}

export interface JournalCategoryGroup {
  key: string
  kind: 'category'
  category: string
  count: number
  rows: JournalIssueRow[]
}

export type JournalGroup = JournalMonthGroup | JournalCategoryGroup
export type JournalGrouping = 'time' | 'category'

export type JournalSourceResolution =
  | {
      available: true
      document: Document
      /**
       * The stored version. A same-text re-review replaces its report in place,
       * so this is the canonical current report for the addressed version.
       */
      version: DocumentVersion
      issue: Issue
    }
  | {
      available: false
      reason: 'document-missing' | 'version-missing' | 'issue-missing' | 'invalid-report'
    }

/**
 * The exact issue and level event ids a `review_retraction` takes out of the
 * live projections. A target is honoured only when it belongs to the same
 * profile, document, and version, so a malformed record cannot hide an
 * unrelated event; a later valid review keeps its own new ids and stays visible.
 */
export function retractedJournalEventIds(events: readonly JournalEvent[]): ReadonlySet<string> {
  const targetable = new Map<
    string,
    { profileId: string; documentId: string; documentVersionId: string }
  >()
  for (const event of events) {
    if (event.kind === 'issue' || event.kind === 'level') {
      targetable.set(event.id, {
        profileId: event.profileId,
        documentId: event.documentId,
        documentVersionId: event.documentVersionId
      })
    }
  }

  const retracted = new Set<string>()
  for (const event of events) {
    if (event.kind !== 'review_retraction') continue
    for (const targetEventId of event.targetEventIds) {
      const target = targetable.get(targetEventId)
      if (!target) continue
      if (
        target.profileId !== event.profileId ||
        target.documentId !== event.documentId ||
        target.documentVersionId !== event.documentVersionId
      ) {
        continue
      }
      retracted.add(targetEventId)
    }
  }
  return retracted
}

/**
 * The ledger without review-retracted events. Every read model runs on this
 * view so retracted issue and level events disappear together from rows,
 * counts, stats, level impressions, topics, and drills.
 */
export function visibleJournalEvents(events: readonly JournalEvent[]): JournalEvent[] {
  const retracted = retractedJournalEventIds(events)
  if (retracted.size === 0) return [...events]
  return events.filter((event) => !retracted.has(event.id))
}

/** The journal state after replaying correction and retraction events. */
export interface CurrentJournalIssue {
  /** The original `issue` event; its id is the stable address. */
  event: JournalIssueEvent
  /** The latest correction for this filing. */
  issue: Issue
}

/**
 * Replays the append-only ledger into its current issue set. Revisions replace
 * the correction text for their target event, retractions remove it from the
 * live projection, review retractions remove both issue and level events, and
 * nothing is mutated or deleted. Order stays file order (the original filing
 * order), so a correction does not move a row in time.
 */
export function currentJournalIssueEvents(events: readonly JournalEvent[]): CurrentJournalIssue[] {
  const states = new Map<string, { event: JournalIssueEvent; issue: Issue; removed: boolean }>()

  for (const event of visibleJournalEvents(events)) {
    if (event.kind === 'issue') {
      states.set(event.id, { event, issue: event.issue, removed: false })
      continue
    }
    if (event.kind !== 'issue_revision' && event.kind !== 'issue_retraction') continue

    const state = states.get(event.targetEventId)
    if (!state) continue
    if (
      state.event.profileId !== event.profileId ||
      state.event.documentId !== event.documentId ||
      state.event.documentVersionId !== event.documentVersionId
    ) {
      continue
    }
    if (event.kind === 'issue_retraction') state.removed = true
    else state.issue = event.issue
  }

  return [...states.values()]
    .filter((state) => !state.removed)
    .map(({ event, issue }) => ({ event, issue }))
}

interface TimeBucket {
  key: string
  start: Date
  end: Date
  partial: boolean
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function startOfLocalWeek(date: Date): Date {
  const day = startOfLocalDay(date)
  const sinceMonday = (day.getDay() + 6) % 7
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - sinceMonday)
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

function startOfLocalMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1)
}

function monthIndex(date: Date): number {
  return date.getFullYear() * 12 + date.getMonth()
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function weekKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

function weekBuckets(now: Date, count: number): TimeBucket[] {
  const current = startOfLocalWeek(now)
  const first = addDays(current, -7 * (count - 1))
  const buckets: TimeBucket[] = []
  for (let index = 0; index < count; index += 1) {
    const start = addDays(first, index * 7)
    const end = addDays(start, 7)
    buckets.push({
      key: weekKey(start),
      start,
      end,
      partial: now >= start && now < end
    })
  }
  return buckets
}

function monthBuckets(first: Date, count: number, now: Date): TimeBucket[] {
  const buckets: TimeBucket[] = []
  for (let index = 0; index < count; index += 1) {
    const start = addMonths(first, index)
    const end = addMonths(start, 1)
    buckets.push({
      key: monthKey(start),
      start,
      end,
      partial: now >= start && now < end
    })
  }
  return buckets
}

function rangeBuckets(
  events: readonly JournalEvent[],
  range: JournalRange,
  now: Date
): TimeBucket[] {
  if (range === '8w') return weekBuckets(now, 8)
  if (range === '6m') return monthBuckets(addMonths(startOfLocalMonth(now), -5), 6, now)

  const current = startOfLocalMonth(now)
  let earliest = current
  let latest = current
  for (const event of events) {
    const filed = new Date(event.filedAt)
    if (Number.isNaN(filed.getTime())) continue
    const month = startOfLocalMonth(filed)
    if (monthIndex(month) < monthIndex(earliest)) earliest = month
    if (monthIndex(month) > monthIndex(latest)) latest = month
  }
  const count = monthIndex(latest) - monthIndex(earliest) + 1
  return monthBuckets(earliest, count, now)
}

function bucketIndex(buckets: readonly TimeBucket[], date: Date): number {
  return buckets.findIndex((bucket) => date >= bucket.start && date < bucket.end)
}

function bucketIso(bucket: TimeBucket): JournalBucket {
  return {
    key: bucket.key,
    start: bucket.start.toISOString(),
    end: bucket.end.toISOString(),
    partial: bucket.partial
  }
}

const TOP_CATEGORY_BAND = 6

/**
 * The band's read: buckets share one scale, categories are exact trimmed
 * strings, and excluded records are gone before any count. `now` is explicit so
 * the read is testable and the local week/month boundary never drifts.
 */
export function journalStats(
  events: readonly JournalEvent[],
  range: JournalRange,
  now: Date
): JournalStats {
  const visible = visibleJournalEvents(events)
  const totals = journalCount(visible)
  const exclusions = journalExclusions(visible)
  const buckets = rangeBuckets(visible, range, now)
  const bucketCounts = buckets.map(() => 0)
  const categories = new Map<string, { count: number; bucketCounts: number[]; latest: string }>()
  let rangeTotal = 0
  let rangeExcluded = 0
  let reviews = 0

  for (const event of visible) {
    const filed = new Date(event.filedAt)
    if (Number.isNaN(filed.getTime())) continue
    const index = bucketIndex(buckets, filed)
    if (index < 0) continue

    if (event.kind === 'level') reviews += 1
  }

  for (const current of currentJournalIssueEvents(visible)) {
    const event = current.event
    const filed = new Date(event.filedAt)
    if (Number.isNaN(filed.getTime())) continue
    const index = bucketIndex(buckets, filed)
    if (index < 0) continue

    if (exclusions.has(event.id)) {
      rangeExcluded += 1
      continue
    }

    rangeTotal += 1
    bucketCounts[index] = (bucketCounts[index] ?? 0) + 1
    const category = current.issue.category.trim()
    const entry = categories.get(category) ?? {
      count: 0,
      bucketCounts: buckets.map(() => 0),
      latest: event.filedAt
    }
    entry.count += 1
    entry.bucketCounts[index] = (entry.bucketCounts[index] ?? 0) + 1
    if (event.filedAt > entry.latest) entry.latest = event.filedAt
    categories.set(category, entry)
  }

  const ranked = [...categories.entries()]
    .map(([category, entry]) => ({
      category,
      count: entry.count,
      bucketCounts: entry.bucketCounts,
      latest: entry.latest
    }))
    .sort(
      (left, right) =>
        right.count - left.count ||
        right.latest.localeCompare(left.latest) ||
        left.category.localeCompare(right.category)
    )
    .map(({ category, count, bucketCounts: counts }) => ({
      category,
      count,
      bucketCounts: counts
    }))

  const tail = ranked.slice(TOP_CATEGORY_BAND)
  return {
    range,
    totals,
    rangeTotal,
    rangeExcluded,
    reviews,
    buckets: buckets.map((bucket, index) => ({
      ...bucketIso(bucket),
      count: bucketCounts[index] ?? 0
    })),
    categories: ranked,
    other: {
      categories: tail.length,
      count: tail.reduce((sum, row) => sum + row.count, 0)
    }
  }
}

/**
 * The canonical read for topics (#23) and 常错优先 (#24): the same 8-week
 * window the journal opens on, non-excluded only, exact names + counts, top 3.
 */
export function journalTopCategories(
  events: readonly JournalEvent[],
  now: Date,
  limit = 3
): JournalTopCategories {
  const stats = journalStats(events, '8w', now)
  return {
    categories: stats.categories
      .slice(0, Math.max(0, Math.trunc(limit)))
      .map(({ category, count }) => ({ category, count }))
  }
}

export interface JournalFilter {
  category?: string | null
  query?: string | null
}

/** Case- and width-insensitive free text; quotes and L1 explanations both match. */
function searchable(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().trim()
}

/**
 * The list filters: one exact trimmed category and free text over quote, fix,
 * category, L1 explanation, and document title. Rows keep their newest-first
 * order. Excluded rows are not filtered out here — they remain visible.
 */
export function filterJournalRows(
  rows: readonly JournalIssueRow[],
  filter: JournalFilter
): JournalIssueRow[] {
  const category = filter.category?.trim() ?? ''
  const query = filter.query === undefined || filter.query === null ? '' : searchable(filter.query)
  return rows.filter((row) => {
    if (category.length > 0 && row.category !== category) return false
    if (query.length === 0) return true
    return (
      searchable(row.quote).includes(query) ||
      searchable(row.suggestedFix).includes(query) ||
      searchable(row.category).includes(query) ||
      searchable(row.explanationL1).includes(query) ||
      searchable(row.documentTitle).includes(query)
    )
  })
}

function newestFirst(rows: readonly JournalIssueRow[]): JournalIssueRow[] {
  return rows.slice().sort((left, right) => right.filedAt.localeCompare(left.filedAt))
}

/**
 * `按时间` groups by local calendar month, newest first. `按类别` groups by the
 * exact trimmed category, ranked by count then recency. The renderer owns
 * collapse state; grouping itself never drops or merges a row.
 */
export function groupJournalRows(
  rows: readonly JournalIssueRow[],
  grouping: JournalGrouping
): JournalGroup[] {
  if (grouping === 'time') {
    const groups = new Map<string, JournalMonthGroup>()
    for (const row of rows) {
      const filed = new Date(row.filedAt)
      if (Number.isNaN(filed.getTime())) continue
      const year = filed.getFullYear()
      const month = filed.getMonth() + 1
      const key = `${year}-${pad(month)}`
      const group = groups.get(key) ?? {
        key,
        kind: 'month' as const,
        year,
        month,
        count: 0,
        rows: []
      }
      group.rows.push(row)
      group.count += 1
      groups.set(key, group)
    }
    return [...groups.values()]
      .sort((left, right) => right.key.localeCompare(left.key))
      .map((group) => ({ ...group, rows: newestFirst(group.rows) }))
  }

  const groups = new Map<string, JournalCategoryGroup>()
  for (const row of rows) {
    const group = groups.get(row.category) ?? {
      key: row.category,
      kind: 'category' as const,
      category: row.category,
      count: 0,
      rows: []
    }
    group.rows.push(row)
    group.count += 1
    groups.set(row.category, group)
  }
  return [...groups.values()]
    .map((group) => ({ ...group, rows: newestFirst(group.rows) }))
    .sort(
      (left, right) =>
        right.count - left.count ||
        right.rows[0]!.filedAt.localeCompare(left.rows[0]!.filedAt) ||
        left.category.localeCompare(right.category)
    )
}

/**
 * The exact source link (#9): `documentId + documentVersionId + issue id`.
 * Missing anything means unavailable — there is no fuzzy re-anchoring, and the
 * row keeps its own snapshot.
 *
 * The stored version is the canonical current report: a same-text re-review
 * replaces it in place and keeps surviving issue ids, so its issue carries the
 * latest correction. A retracted issue is not in the report and its row is not
 * in the live ledger.
 */
export function resolveJournalSource(
  document: Document | null,
  documentVersionId: string,
  issueId: string
): JournalSourceResolution {
  if (!document) return { available: false, reason: 'document-missing' }
  const version = document.versions.find((entry) => entry.id === documentVersionId)
  if (!version) return { available: false, reason: 'version-missing' }
  // An improvement version never carries an issue; the journal cannot address it.
  if (reviewModeOf(version) !== 'correctness') {
    return { available: false, reason: 'issue-missing' }
  }
  // An invalid stored version is never a report: no marks, cards, or detail
  // surface may open it. The raw version stays on disk for the record.
  if (
    !version.summaryL1 ||
    invalidFeedbackFields({ summaryL1: version.summaryL1, issues: version.issues }).length > 0
  ) {
    return { available: false, reason: 'invalid-report' }
  }
  const issue = version.issues.find((entry) => entry.id === issueId)
  if (issue) return { available: true, document, version, issue }
  return { available: false, reason: 'issue-missing' }
}

/**
 * The latest decision per target event. Iteration order is file order, so an
 * append-only replay produces the same map; `undo` clears the exclusion.
 */
export function journalExclusions(
  events: readonly JournalEvent[]
): Map<string, JournalExclusionSnapshot> {
  const latest = new Map<string, JournalExclusionSnapshot | null>()
  for (const event of events) {
    if (event.kind !== 'exclusion') continue
    latest.set(
      event.targetEventId,
      event.action === 'exclude'
        ? {
            outcome: event.outcome ?? null,
            reasonL1: event.reasonL1 ?? null,
            at: event.at
          }
        : null
    )
  }

  const excluded = new Map<string, JournalExclusionSnapshot>()
  for (const [targetEventId, snapshot] of latest) {
    if (snapshot !== null) excluded.set(targetEventId, snapshot)
  }
  return excluded
}

function rowFor(
  event: JournalIssueEvent,
  issue: Issue,
  exclusions: ReadonlyMap<string, JournalExclusionSnapshot>,
  practiceCounts: Readonly<Record<string, number>>
): JournalIssueRow {
  const exclusion = exclusions.get(event.id) ?? null
  const practiced = practiceCounts[event.id]
  return {
    eventId: event.id,
    filedAt: event.filedAt,
    issueId: issue.id,
    category: issue.category.trim(),
    quote: issue.quote,
    suggestedFix: issue.suggestedFix,
    explanationL1: issue.explanationL1,
    sentence: event.sentence,
    sentenceStart: event.sentenceStart,
    sentenceEnd: event.sentenceEnd,
    targetStart: event.targetStart,
    targetEnd: event.targetEnd,
    documentId: event.documentId,
    documentVersionId: event.documentVersionId,
    documentVersionLabel: null,
    documentTitle: event.documentTitle,
    documentKind: event.documentKind,
    excluded: exclusion !== null,
    exclusion,
    practiceCount:
      typeof practiced === 'number' && Number.isInteger(practiced) && practiced > 0 ? practiced : 0
  }
}

/**
 * The all-time header and rail badge read. `issues` is non-excluded only, so
 * the badge and the header never disagree; `reviews` counts every settled
 * review, including zero-issue and unchanged ones.
 */
export function journalCount(events: readonly JournalEvent[]): JournalTotals {
  const visible = visibleJournalEvents(events)
  const excluded = journalExclusions(visible)
  let issues = 0
  let removed = 0
  let reviews = 0
  for (const event of visible) {
    if (event.kind === 'level') reviews += 1
  }
  for (const current of currentJournalIssueEvents(visible)) {
    if (excluded.has(current.event.id)) removed += 1
    else issues += 1
  }
  return { issues, excluded: removed, reviews }
}

/** All current issue rows, newest first. Level and decision events never become rows. */
export function journalRows(
  events: readonly JournalEvent[],
  practiceCounts: Readonly<Record<string, number>> = {}
): JournalIssueRow[] {
  const visible = visibleJournalEvents(events)
  const exclusions = journalExclusions(visible)
  return currentJournalIssueEvents(visible)
    .map(({ event, issue }) => rowFor(event, issue, exclusions, practiceCounts))
    .sort((left, right) => right.filedAt.localeCompare(left.filedAt))
}
