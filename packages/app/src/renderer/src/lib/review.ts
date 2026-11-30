import { reviewModeOf, type DocumentVersion, type Issue, type RunState } from '@sema/shared'
import { reviewIsDisplayable } from './review-availability'

export interface ReviewSegment {
  text: string
  /** The issue whose mark covers this run, or null for plain prose. */
  issueId: string | null
}

export interface ReviewParagraph {
  /** Absolute document offset of the paragraph start. */
  start: number
  segments: ReviewSegment[]
}

/** Cards, marks, and the queue all number issues in document order. */
export function orderIssues(issues: readonly Issue[]): Issue[] {
  return issues.slice().sort((left, right) => left.start - right.start || left.end - right.end)
}

/**
 * The filing line belongs only to the version the live run just settled. An
 * older version selected from the version menu is historical, so it shows
 * nothing even while a newer run's state is in memory.
 */
export function liveFiledIssueCount(
  run: RunState | null,
  version: { id: string } | null
): number | null {
  if (!run || version === null) return null
  if (run.status !== 'settled' && run.status !== 'settled-empty') return null
  // A reused report was filed by its original run; this click filed nothing.
  if (run.reused) return null
  return run.documentVersionId === version.id ? run.filedIssueCount : null
}

export interface VersionLabel {
  id: string
  /** 1-based document order: the oldest settled version is v1. */
  number: number
  label: string
}

/**
 * `v3 ▾` numbers versions in document order, oldest first. The menu reverses
 * this list for reading; the label itself never depends on the menu order.
 */
export function versionLabels(versions: readonly { id: string }[]): VersionLabel[] {
  return versions.map((version, index) => ({
    id: version.id,
    number: index + 1,
    label: `v${index + 1}`
  }))
}

export function versionLabel(
  versions: readonly { id: string }[],
  versionId: string
): string | null {
  return versionLabels(versions).find((entry) => entry.id === versionId)?.label ?? null
}

/** `vN · word count · reviewedAt`: the menu's date, in the profile's UI language. */
export function formatReviewedAt(iso: string, locale: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
}

export interface CategoryCount {
  /** The exact string the run returned; never trimmed, merged, or renamed. */
  category: string
  count: number
}

/** Filter chips: exact strings from this run, first appearance first. */
export function categoryCounts(issues: readonly Issue[]): CategoryCount[] {
  const counts = new Map<string, number>()
  for (const issue of issues) {
    counts.set(issue.category, (counts.get(issue.category) ?? 0) + 1)
  }
  return [...counts].map(([category, count]) => ({ category, count }))
}

/**
 * The filter is a view of the card list only; the queue and counter keep using
 * the version's full document order. A null filter means `全部`.
 */
export function filteredIssues(issues: readonly Issue[], category: string | null): Issue[] {
  const ordered = orderIssues(issues)
  if (category === null) return ordered
  return ordered.filter((issue) => issue.category === category)
}

/** Selecting an issue outside the active filter snaps the filter back to `全部`. */
export function categoryFilterAfterSelection(
  filter: string | null,
  issue: Pick<Issue, 'category'>
): string | null {
  return filter !== null && issue.category !== filter ? null : filter
}

export interface ReviewKeyEvent {
  key: string
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
}

export type ReviewKeyAction = 'next' | 'previous'

function isFieldTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false
  const { tagName, isContentEditable } = target as {
    tagName?: unknown
    isContentEditable?: unknown
  }
  if (isContentEditable === true) return true
  if (typeof tagName !== 'string') return false
  const tag = tagName.toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

/**
 * `j` / `k` move the queue only when focus is outside a field. Modifier
 * combinations stay with the OS and the app; the caret never moves here.
 */
export function reviewKeyAction(event: ReviewKeyEvent, target: unknown): ReviewKeyAction | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null
  if (isFieldTarget(target)) return null
  if (event.key === 'j' || event.key === 'J') return 'next'
  if (event.key === 'k' || event.key === 'K') return 'previous'
  return null
}

/**
 * `见过 N 次` appears at N ≥ 2. Main counts the profile journal (category AND
 * normalized quote); the renderer only maps the current issue's id to a number.
 */
export function seenCountForIssue(
  counts: Readonly<Record<string, number>> | null,
  issueId: string
): number | null {
  const count = counts?.[issueId]
  return typeof count === 'number' && Number.isInteger(count) && count >= 2 ? count : null
}

interface ClippedIssue {
  id: string
  start: number
  end: number
}

/**
 * Turns the immutable version text plus its issues into paragraphs of plain
 * and marked runs. A mark that crosses a newline is clipped to each paragraph;
 * overlapping issues share no character (the earlier issue wins). The review is
 * read-only, so this never touches TipTap or the live draft.
 */
export function reviewParagraphs(text: string, issues: readonly Issue[]): ReviewParagraph[] {
  const valid = issues
    .filter(
      (issue) =>
        Number.isInteger(issue.start) &&
        Number.isInteger(issue.end) &&
        issue.start >= 0 &&
        issue.end <= text.length &&
        issue.end > issue.start
    )
    .slice()
    .sort((left, right) => left.start - right.start || left.end - right.end)

  const paragraphs: ReviewParagraph[] = []
  let lineStart = 0

  for (;;) {
    const newline = text.indexOf('\n', lineStart)
    const lineEnd = newline === -1 ? text.length : newline
    paragraphs.push({
      start: lineStart,
      segments: segmentLine(text, lineStart, lineEnd, valid)
    })
    if (newline === -1) break
    lineStart = newline + 1
  }

  return paragraphs
}

function segmentLine(
  text: string,
  lineStart: number,
  lineEnd: number,
  issues: readonly ClippedIssue[]
): ReviewSegment[] {
  const clipped = issues
    .filter((issue) => issue.start < lineEnd && issue.end > lineStart)
    .map((issue) => ({
      id: issue.id,
      start: Math.max(issue.start, lineStart),
      end: Math.min(issue.end, lineEnd)
    }))

  if (clipped.length === 0) {
    return [{ text: text.slice(lineStart, lineEnd), issueId: null }]
  }

  const boundaries = new Set<number>([lineStart, lineEnd])
  for (const issue of clipped) {
    boundaries.add(issue.start)
    boundaries.add(issue.end)
  }
  const points = [...boundaries].sort((left, right) => left - right)

  const segments: ReviewSegment[] = []
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]!
    const end = points[index + 1]!
    const covering = clipped.find((issue) => issue.start <= start && issue.end >= end)
    const issueId = covering?.id ?? null
    const previous = segments.at(-1)
    if (previous && previous.issueId === issueId) previous.text += text.slice(start, end)
    else segments.push({ text: text.slice(start, end), issueId })
  }
  return segments
}

/** The latest valid correctness report anywhere in the document. */
export function latestCorrectnessReport(
  versions: readonly DocumentVersion[]
): DocumentVersion | null {
  return (
    [...versions]
      .reverse()
      .find((version) => reviewModeOf(version) === 'correctness' && reviewIsDisplayable(version)) ??
    null
  )
}

/**
 * The saved correctness report computed on exactly the live text. This is the
 * only state where 查看结果 may replace the primary review action; an improvement
 * version never matches, even when its original text is identical.
 */
export function correctnessReportForText(
  versions: readonly DocumentVersion[],
  text: string
): DocumentVersion | null {
  return (
    [...versions]
      .reverse()
      .find(
        (version) =>
          reviewModeOf(version) === 'correctness' &&
          reviewIsDisplayable(version) &&
          version.text === text
      ) ?? null
  )
}
