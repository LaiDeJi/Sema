import {
  currentJournalIssueEvents,
  journalExclusions,
  journalTopCategories,
  type DrillCategoryCount,
  type DrillExercise,
  type DrillLength,
  type DrillScope,
  type JournalEvent,
  type JournalIssueEvent
} from '@sema/shared'

/**
 * The drill set builder (docs/design/drill-mode.md:16-27).
 *
 * Excluded events never participate. Candidates are normalised and deduped —
 * one exercise per sentence and one per category + quote — and each candidate
 * prefers a sentence the learner has not attempted in an earlier round. The
 * builder is pure: main supplies the journal events and the attempted-sentence
 * set from `profiles/<id>/drills/`, and the canonical 8-week category read
 * comes from the same journal projection the topics surface uses.
 */

/** A candidate before the generation call writes its L1 instruction. */
export type DrillCandidate = Omit<DrillExercise, 'instructionL1'>

export interface DrillSetInput {
  events: readonly JournalEvent[]
  scope: DrillScope
  length: DrillLength
  /** Injected so the 8-week window and tie-breaking are testable. */
  now: Date
  /** Normalised sentences already attempted in an earlier drill round. */
  attemptedSentences: ReadonlySet<string>
}

export interface DrillSet {
  /** The round in presentation order; at most `length`, fewer when capped. */
  candidates: DrillCandidate[]
  /** Distinct sentences after scope filters, dedupe, and exclusions. */
  eligible: number
  /** Excluded `issue` events this scope would otherwise contain. */
  excluded: number
  /** All-time non-excluded issue events; 0 is the blocked empty journal. */
  journalTotal: number
  roundLength: number
  categories: DrillCategoryCount[]
}

/** Cross-width, cross-case sentence identity for dedupe and attempt matching. */
export function normalizeSentenceKey(sentence: string): string {
  return sentence.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase()
}

function normalizeQuoteKey(quote: string): string {
  return normalizeSentenceKey(quote)
}

/** Categories stay exact trimmed strings; only the dedupe key normalises width. */
function normalizeCategoryKey(category: string): string {
  return category.normalize('NFKC').trim()
}

function mistakeKey(event: JournalIssueEvent): string {
  return `${normalizeCategoryKey(event.issue.category)}\u0000${normalizeQuoteKey(event.issue.quote)}`
}

/** All-time non-excluded counts per exact trimmed category, ranked. */
export function drillCategoryCounts(events: readonly JournalEvent[]): DrillCategoryCount[] {
  const excluded = journalExclusions(events)
  const counts = new Map<string, number>()
  for (const { event, issue } of currentJournalIssueEvents(events)) {
    if (excluded.has(event.id)) continue
    const category = issue.category.trim()
    counts.set(category, (counts.get(category) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((left, right) => right.count - left.count || left.category.localeCompare(right.category))
}

function inScope(event: JournalIssueEvent, scope: DrillScope): boolean {
  if (scope.mode !== 'pick') return true
  return event.issue.category.trim() === scope.category
}

export function buildDrillSet(input: DrillSetInput): DrillSet {
  const excluded = journalExclusions(input.events)
  const issues = currentJournalIssueEvents(input.events).map(
    ({ event, issue }): JournalIssueEvent => ({ ...event, issue })
  )
  const journalTotal = issues.filter((event) => !excluded.has(event.id)).length
  const categories = drillCategoryCounts(input.events)

  // `常错优先`: the canonical 8-week ranking decides category priority; the
  // rest fills afterwards. `全部错题` and `自己挑` have one priority tier.
  const topRank = new Map(
    journalTopCategories(input.events, input.now, 3).categories.map((row, index) => [
      row.category,
      index
    ])
  )
  function priority(event: JournalIssueEvent): number {
    if (input.scope.mode !== 'weak-first') return 0
    return topRank.get(event.issue.category.trim()) ?? 3
  }

  const seenCounts = new Map<string, number>()
  for (const event of issues) {
    if (excluded.has(event.id)) continue
    const key = mistakeKey(event)
    seenCounts.set(key, (seenCounts.get(key) ?? 0) + 1)
  }

  const scoped = issues.filter((event) => inScope(event, input.scope))
  // The range line speaks about the whole journal: `计入练习的 40 条`.
  const excludedTotal = issues.filter((event) => excluded.has(event.id)).length
  const candidates = scoped
    .filter((event) => !excluded.has(event.id))
    .sort((left, right) => {
      const byPriority = priority(left) - priority(right)
      if (byPriority !== 0) return byPriority
      const leftAttempted = input.attemptedSentences.has(normalizeSentenceKey(left.sentence))
      const rightAttempted = input.attemptedSentences.has(normalizeSentenceKey(right.sentence))
      if (leftAttempted !== rightAttempted) return leftAttempted ? 1 : -1
      return right.filedAt.localeCompare(left.filedAt) || left.id.localeCompare(right.id)
    })

  // Two dedupe keys, one pass: a sentence appears once, and a category + quote
  // pair appears once even across different sentences.
  const sentences = new Set<string>()
  const mistakes = new Set<string>()
  const chosen: JournalIssueEvent[] = []
  for (const event of candidates) {
    const sentenceKey = normalizeSentenceKey(event.sentence)
    const key = mistakeKey(event)
    if (sentences.has(sentenceKey) || mistakes.has(key)) continue
    sentences.add(sentenceKey)
    mistakes.add(key)
    chosen.push(event)
  }

  const roundLength = Math.min(input.length, chosen.length)
  return {
    candidates: chosen.slice(0, roundLength).map((event) => ({
      sourceEventId: event.id,
      category: event.issue.category.trim(),
      sentence: event.sentence,
      targetStart: event.targetStart,
      targetEnd: event.targetEnd,
      filedAt: event.filedAt,
      documentId: event.documentId,
      documentTitle: event.documentTitle,
      documentKind: event.documentKind,
      seenCount: seenCounts.get(mistakeKey(event)) ?? 1,
      suggestedFix: event.issue.suggestedFix,
      explanationL1: event.issue.explanationL1
    })),
    eligible: chosen.length,
    excluded: excludedTotal,
    journalTotal,
    roundLength,
    categories
  }
}
