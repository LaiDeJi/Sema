import { z } from 'zod'
import { IssueSchema, type Issue } from './feedback'
import { FRAMEWORK_IDS } from './levels'
import type { DocumentKind, DocumentTimestamp } from './documents'

/**
 * Journal records are append-only events, one JSON line per event in
 * `profiles/<id>/journal/events.jsonl` (docs/design/journal-stats.md).
 * SQLite is only a rebuildable index, never the source of truth.
 *
 * #20 owns the `issue` and `level` variants; #25 appends `exclusion`. An
 * unchanged-text re-review may append `issue_revision` / `issue_retraction`
 * rather than rewriting a filed event: the latest report is canonical, while
 * every older event remains in the file as history.
 */
export const JOURNAL_SCHEMA_VERSION = 1

const JournalBaseFields = {
  v: z.literal(JOURNAL_SCHEMA_VERSION),
  id: z.string().min(1),
  profileId: z.string().min(1),
  documentId: z.string().min(1),
  filedAt: z.iso.datetime(),
  source: z.literal('feedback')
}

/**
 * `issue` is one settled error, with everything a drill or a deleted-document
 * row needs: the immutable sentence, its document offsets, the target span
 * relative to that sentence, and the issue itself (whose id is addressable via
 * `documentVersionId + issue.id`).
 */
export const JournalIssueEventSchema = z
  .object({
    ...JournalBaseFields,
    kind: z.literal('issue'),
    documentVersionId: z.string().min(1),
    documentTitle: z.string().min(1),
    documentKind: z.enum(['free', 'practice']),
    /** The sentence as it was reviewed; never re-derived later. */
    sentence: z.string().min(1),
    sentenceStart: z.number().int().nonnegative(),
    sentenceEnd: z.number().int().nonnegative(),
    /** The issue's span inside `sentence` (relative, for #10's target mark). */
    targetStart: z.number().int().nonnegative(),
    targetEnd: z.number().int().nonnegative(),
    issue: IssueSchema
  })
  .superRefine((event, ctx) => {
    if (event.sentenceEnd <= event.sentenceStart) {
      ctx.addIssue({
        code: 'custom',
        message: 'sentenceEnd must be after sentenceStart',
        path: ['sentenceEnd']
      })
    }
    if (event.targetEnd <= event.targetStart || event.targetEnd > event.sentence.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'target span must lie inside the sentence',
        path: ['targetEnd']
      })
      return
    }
    if (event.sentence.slice(event.targetStart, event.targetEnd) !== event.issue.quote) {
      ctx.addIssue({
        code: 'custom',
        message: 'target span must slice to the issue quote',
        path: ['targetStart']
      })
    }
  })
export type JournalIssueEvent = z.infer<typeof JournalIssueEventSchema>

/**
 * A same-text re-review's changed correction for an issue already filed. It
 * targets the original `issue` event by id and carries the complete current
 * issue, so readers can project the latest correction without mutating the
 * ledger. Event ids stay stable: exclusions and practice counts still address
 * the original filing.
 */
export const JournalIssueRevisionEventSchema = z.object({
  ...JournalBaseFields,
  kind: z.literal('issue_revision'),
  documentVersionId: z.string().min(1),
  /** The `issue` event whose correction this replaces. */
  targetEventId: z.string().min(1),
  issue: IssueSchema
})
export type JournalIssueRevisionEvent = z.infer<typeof JournalIssueRevisionEventSchema>

/**
 * A same-text re-review no longer reports a previously filed issue. The event
 * stays in the ledger; the projection hides it from the live report, stats,
 * and drill building. Nothing is deleted, so an index rebuild replays the same
 * visible state.
 */
export const JournalIssueRetractionEventSchema = z.object({
  ...JournalBaseFields,
  kind: z.literal('issue_retraction'),
  documentVersionId: z.string().min(1),
  /** The `issue` event the latest report no longer contains. */
  targetEventId: z.string().min(1)
})
export type JournalIssueRetractionEvent = z.infer<typeof JournalIssueRetractionEventSchema>

/**
 * A stored version whose report is not learner-facing prose (a language label,
 * a bare test word, a field name, or meta instructions). The raw version and its
 * original events stay in place; this append-only record takes their exact issue
 * and level event ids out of every live projection. `invalidFields` holds field
 * paths only, never the invalid content.
 */
export const JournalReviewRetractionEventSchema = z.object({
  ...JournalBaseFields,
  kind: z.literal('review_retraction'),
  documentVersionId: z.string().min(1),
  /** The exact `issue` and `level` events this version still has live. */
  targetEventIds: z.array(z.string().min(1)).min(1),
  /** Detector field paths, e.g. `summaryL1`, `issues.0.explanationL1`. */
  invalidFields: z.array(z.string().min(1)).min(1)
})
export type JournalReviewRetractionEvent = z.infer<typeof JournalReviewRetractionEventSchema>

/** One level impression per settled review, including empty and unchanged. */
export const JournalLevelEventSchema = z.object({
  ...JournalBaseFields,
  kind: z.literal('level'),
  documentVersionId: z.string().min(1),
  framework: z.enum(FRAMEWORK_IDS),
  level: z.string().min(1)
})
export type JournalLevelEvent = z.infer<typeof JournalLevelEventSchema>

/** The settled outcome of the one lightweight second-opinion run (#25). */
export const JOURNAL_EXCLUSION_OUTCOMES = ['agreed', 'disagreed', 'unavailable'] as const
export const JournalExclusionOutcomeSchema = z.enum(JOURNAL_EXCLUSION_OUTCOMES)
export type JournalExclusionOutcome = z.infer<typeof JournalExclusionOutcomeSchema>

/**
 * A false-positive decision, append-only (#9, #25). The last event per target
 * wins; `undo` appends its own event and deletes nothing. `outcome` belongs to
 * `exclude` only: it records what the second-opinion run said, while the user's
 * click is final. The journal UI treats an absent exclusion as not excluded.
 */
export const JournalExclusionEventSchema = z
  .object({
    ...JournalBaseFields,
    kind: z.literal('exclusion'),
    /** The `issue` event the decision is about. */
    targetEventId: z.string().min(1),
    action: z.enum(['exclude', 'undo']),
    outcome: JournalExclusionOutcomeSchema.optional(),
    reasonL1: z.string().optional(),
    at: z.iso.datetime()
  })
  .superRefine((event, ctx) => {
    if (event.action === 'exclude' && event.outcome === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'an exclusion needs its second-opinion outcome',
        path: ['outcome']
      })
    }
    if (event.action === 'undo' && event.outcome !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'an undo carries no outcome',
        path: ['outcome']
      })
    }
  })
export type JournalExclusionEvent = z.infer<typeof JournalExclusionEventSchema>

interface ExclusionEventCommon {
  id: string
  profileId: string
  /** The target issue event's document, carried by the base event fields. */
  documentId: string
  targetEventId: string
  filedAt: DocumentTimestamp
  at: DocumentTimestamp
}

export type ExclusionEventInput = ExclusionEventCommon &
  (
    | {
        action: 'exclude'
        outcome: JournalExclusionOutcome
        reasonL1?: string
      }
    | { action: 'undo' }
  )

/**
 * Builds one append-only decision event (#9, #25). The caller keeps the target
 * snapshot untouched: undo is a new event, never a rewrite of the exclusion.
 */
export function buildExclusionJournalEvent(input: ExclusionEventInput): JournalExclusionEvent {
  const reason = input.action === 'exclude' ? input.reasonL1?.trim() : undefined
  return {
    v: JOURNAL_SCHEMA_VERSION,
    id: input.id,
    kind: 'exclusion',
    profileId: input.profileId,
    documentId: input.documentId,
    filedAt: input.filedAt,
    source: 'feedback',
    targetEventId: input.targetEventId,
    action: input.action,
    ...(input.action === 'exclude'
      ? {
          outcome: input.outcome,
          ...(reason !== undefined && reason.length > 0 ? { reasonL1: reason } : {})
        }
      : {}),
    at: input.at
  }
}

export const JournalEventSchema = z.discriminatedUnion('kind', [
  JournalIssueEventSchema,
  JournalLevelEventSchema,
  JournalExclusionEventSchema,
  JournalIssueRevisionEventSchema,
  JournalIssueRetractionEventSchema,
  JournalReviewRetractionEventSchema
])
export type JournalEvent = z.infer<typeof JournalEventSchema>

export interface SentenceSnapshot {
  sentence: string
  sentenceStart: number
  sentenceEnd: number
}

/** Common English abbreviations that must not end a sentence. */
const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'st',
  'jr',
  'sr',
  'vs',
  'etc',
  'e.g',
  'i.e'
])

const CJK_TERMINATORS = new Set(['。', '！', '？', '…'])
const CLOSERS = new Set(['"', "'", '”', '’', '」', '』', '）', ')', ']', '】'])

function isSpace(character: string | undefined): boolean {
  return character !== undefined && /\s/u.test(character)
}

/** A period ends a sentence only after a word that is not an abbreviation. */
function isPeriodBoundary(text: string, index: number): boolean {
  if (!isSpace(text[index + 1]) && text[index + 1] !== undefined) return false

  let wordStart = index - 1
  while (wordStart >= 0 && /[A-Za-z.]/u.test(text[wordStart]!)) wordStart -= 1
  const word = text.slice(wordStart + 1, index).toLowerCase()
  if (word.length === 0) return true
  if (ABBREVIATIONS.has(word)) return false
  // An initial such as `J.` in `J. K. Rowling` is not a boundary.
  if (/^[a-z]$/u.test(word)) return false
  return true
}

function isBoundaryAt(text: string, index: number): boolean {
  const character = text[index]
  if (character === '\n') return true
  if (character === undefined) return false
  if (CJK_TERMINATORS.has(character)) return true
  if (character === '.') return isPeriodBoundary(text, index)
  return false
}

/**
 * The sentence containing `[start, end)` with exact document offsets, used for
 * the journal's immutable snapshot. Boundaries are `. ! ? 。！？…` and newlines;
 * common abbreviations and initials do not split. Surrounding whitespace is
 * trimmed and the offsets stay exact, so `text.slice(sentenceStart, sentenceEnd)`
 * always equals `sentence`.
 *
 * Known limitation: this is a heuristic, not a full sentence tokenizer. It only
 * has to be stable, not perfect — the snapshot is stored, never re-derived.
 */
export function sentenceForSpan(text: string, start: number, end: number): SentenceSnapshot {
  const spanStart = Math.max(0, Math.min(start, text.length))
  const spanEnd = Math.max(spanStart, Math.min(end, text.length))

  // A span may include its own terminator; the previous boundary is strictly
  // before the span, never at its first character.
  let boundary = -1
  for (let index = Math.min(spanStart - 1, text.length - 1); index >= 0; index -= 1) {
    if (isBoundaryAt(text, index)) {
      boundary = index
      break
    }
  }

  let sentenceStart = boundary < 0 ? 0 : boundary + 1
  while (sentenceStart < text.length && isSpace(text[sentenceStart])) sentenceStart += 1

  let sentenceEnd = text.length
  for (let index = spanEnd; index < text.length; index += 1) {
    if (isBoundaryAt(text, index)) {
      sentenceEnd = index + 1
      // Keep closing quotes/brackets attached to the sentence they close.
      while (sentenceEnd < text.length && CLOSERS.has(text[sentenceEnd]!)) sentenceEnd += 1
      break
    }
  }
  while (sentenceEnd > sentenceStart && isSpace(text[sentenceEnd - 1])) sentenceEnd -= 1

  return { sentence: text.slice(sentenceStart, sentenceEnd), sentenceStart, sentenceEnd }
}

export interface IssueEventInput {
  id: string
  profileId: string
  documentId: string
  documentVersionId: string
  documentTitle: string
  documentKind: DocumentKind
  filedAt: DocumentTimestamp
  text: string
  issue: Issue
}

/** Builds the one `issue` event filed for an issue at settle. */
export function buildIssueJournalEvent(input: IssueEventInput): JournalIssueEvent {
  const snapshot = sentenceForSpan(input.text, input.issue.start, input.issue.end)
  return {
    v: JOURNAL_SCHEMA_VERSION,
    id: input.id,
    kind: 'issue',
    profileId: input.profileId,
    documentId: input.documentId,
    documentVersionId: input.documentVersionId,
    documentTitle: input.documentTitle,
    documentKind: input.documentKind,
    filedAt: input.filedAt,
    source: 'feedback',
    sentence: snapshot.sentence,
    sentenceStart: snapshot.sentenceStart,
    sentenceEnd: snapshot.sentenceEnd,
    targetStart: input.issue.start - snapshot.sentenceStart,
    targetEnd: input.issue.end - snapshot.sentenceStart,
    issue: input.issue
  }
}

export interface IssueRevisionEventInput {
  id: string
  profileId: string
  documentId: string
  documentVersionId: string
  targetEventId: string
  filedAt: DocumentTimestamp
  issue: Issue
}

/** Builds one correction update for an issue already filed under this version. */
export function buildIssueRevisionJournalEvent(
  input: IssueRevisionEventInput
): JournalIssueRevisionEvent {
  return {
    v: JOURNAL_SCHEMA_VERSION,
    id: input.id,
    kind: 'issue_revision',
    profileId: input.profileId,
    documentId: input.documentId,
    documentVersionId: input.documentVersionId,
    filedAt: input.filedAt,
    source: 'feedback',
    targetEventId: input.targetEventId,
    issue: input.issue
  }
}

export interface IssueRetractionEventInput {
  id: string
  profileId: string
  documentId: string
  documentVersionId: string
  targetEventId: string
  filedAt: DocumentTimestamp
}

/** Builds the append-only note that the latest report no longer has an issue. */
export function buildIssueRetractionJournalEvent(
  input: IssueRetractionEventInput
): JournalIssueRetractionEvent {
  return {
    v: JOURNAL_SCHEMA_VERSION,
    id: input.id,
    kind: 'issue_retraction',
    profileId: input.profileId,
    documentId: input.documentId,
    documentVersionId: input.documentVersionId,
    filedAt: input.filedAt,
    source: 'feedback',
    targetEventId: input.targetEventId
  }
}

export interface LevelEventInput {
  id: string
  profileId: string
  documentId: string
  documentVersionId: string
  filedAt: DocumentTimestamp
  framework: (typeof FRAMEWORK_IDS)[number]
  level: string
}

/** Builds the single `level` event every settled review files. */
export function buildLevelJournalEvent(input: LevelEventInput): JournalLevelEvent {
  return {
    v: JOURNAL_SCHEMA_VERSION,
    id: input.id,
    kind: 'level',
    profileId: input.profileId,
    documentId: input.documentId,
    documentVersionId: input.documentVersionId,
    filedAt: input.filedAt,
    source: 'feedback',
    framework: input.framework,
    level: input.level
  }
}

export interface ReviewRetractionEventInput {
  id: string
  profileId: string
  documentId: string
  documentVersionId: string
  filedAt: DocumentTimestamp
  targetEventIds: readonly string[]
  invalidFields: readonly string[]
}

/** Builds one review retraction for an invalid stored version. */
export function buildReviewRetractionJournalEvent(
  input: ReviewRetractionEventInput
): JournalReviewRetractionEvent {
  return {
    v: JOURNAL_SCHEMA_VERSION,
    id: input.id,
    kind: 'review_retraction',
    profileId: input.profileId,
    documentId: input.documentId,
    documentVersionId: input.documentVersionId,
    filedAt: input.filedAt,
    source: 'feedback',
    targetEventIds: [...input.targetEventIds],
    invalidFields: [...input.invalidFields]
  }
}
