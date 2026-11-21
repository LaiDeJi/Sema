import type { Issue } from '@sema/shared'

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
