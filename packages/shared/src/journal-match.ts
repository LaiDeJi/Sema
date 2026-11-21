import type { JournalEvent, JournalIssueEvent } from './journal'

/**
 * The `见过 N 次` matcher (docs/design/feedback-studio.md:95-101).
 *
 * v1 matches the same category AND the same normalized quote — whitespace
 * collapsed, case- and punctuation-insensitive — across the profile's journal.
 * Categories are never merged; the exact stored string must match. The
 * renderer never aggregates; main runs this over `journal/events.jsonl`.
 */
export function normalizeQuote(quote: string): string {
  return (
    quote
      .normalize('NFKC')
      .toLowerCase()
      // Apostrophes join contractions (`don't` -> `dont`); other punctuation
      // becomes a space, so hyphens and commas do not fuse words.
      .replace(/['’‘`]/gu, '')
      .replace(/[\p{P}\p{S}]/gu, ' ')
      .replace(/\s+/gu, ' ')
      .trim()
  )
}

export interface IssueIdentity {
  category: string
  quote: string
}

export function journalIssueMatches(left: IssueIdentity, right: IssueIdentity): boolean {
  return (
    left.category.trim() === right.category.trim() &&
    normalizeQuote(left.quote) === normalizeQuote(right.quote)
  )
}

/**
 * How many stored `issue` events match, including the current issue when its
 * event has already been filed. Level events are ignored; exclusion filtering
 * (#25) happens before this call.
 */
export function seenIssueCount(events: readonly JournalEvent[], target: IssueIdentity): number {
  let count = 0
  for (const event of events) {
    if (event.kind !== 'issue') continue
    if (journalIssueMatches(event.issue, target)) count += 1
  }
  return count
}

/** Convenience for a caller that already narrowed the union. */
export function seenIssueCountIn(
  events: readonly JournalIssueEvent[],
  target: IssueIdentity
): number {
  return events.reduce(
    (count, event) => (journalIssueMatches(event.issue, target) ? count + 1 : count),
    0
  )
}
