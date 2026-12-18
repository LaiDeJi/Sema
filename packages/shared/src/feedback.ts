import { z } from 'zod'
import { LevelRefSchema, frameworkById, type FrameworkId, type LevelRef } from './levels'

/**
 * Structured feedback contract (docs/design/llm-call-states.md,
 * docs/design/feedback-studio.md, docs/design/journal-stats.md).
 *
 * The studio has two explicit modes:
 * - `correctness` reports clear errors only, and a changed draft is checked
 *   against the latest correctness report;
 * - `improvement` produces one complete goal-level model text plus teaching
 *   notes, and never creates issue, stats, or drill records.
 *
 * Categories are free-form because the LLM derives them per language pair —
 * never hard-code an English-grammar taxonomy here. `estimatedLevel` is always
 * framework-qualified in a settled report; the model's bare code is validated
 * against the profile's framework in main.
 */

export const REVIEW_MODES = ['correctness', 'improvement'] as const
export const ReviewModeSchema = z.enum(REVIEW_MODES)
export type ReviewMode = (typeof REVIEW_MODES)[number]

/** A correctness report is either a full review or a revision check. */
export const REVIEW_KINDS = ['full', 'revision'] as const
export const ReviewKindSchema = z.enum(REVIEW_KINDS)
export type ReviewKind = (typeof REVIEW_KINDS)[number]

export const IMPROVEMENT_NOTE_MAX_CHARS = 400
export const IMPROVEMENT_TEXT_MAX_CHARS = 60_000
export const IMPROVEMENT_REASON_MAX_CHARS = 200
export const FEEDBACK_SUMMARY_MAX_CHARS = 200

const FeedbackIssueContentFields = {
  /** The exact text the issue covers; used for display and revision drills. */
  quote: z
    .string()
    .min(1)
    .describe('An exact substring of the reviewed text, kept inside one sentence.'),
  /** Category name written in the user's L1 (e.g. 时态, article usage in Chinese). */
  category: z
    .string()
    .trim()
    .min(1)
    .describe('A short category name in the learner’s first language, never the language name.'),
  suggestedFix: z
    .string()
    .describe('A concise replacement for the quote; may be a single word or letter.'),
  /** Explanation in the user's L1. */
  explanationL1: z
    .string()
    .trim()
    .min(1)
    .describe(
      'One real explanatory sentence in the learner’s first language, never a language label.'
    )
}

const FeedbackIssueFields = {
  ...FeedbackIssueContentFields,
  /** Character span into the document text. */
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative()
}

function checkSpan(issue: { start: number; end: number }, ctx: z.RefinementCtx): void {
  if (issue.end <= issue.start) {
    ctx.addIssue({ code: 'custom', message: 'Issue end must be after start', path: ['end'] })
  }
}

/**
 * What the model writes for one issue. It quotes the text and names the
 * 1-based occurrence instead of computing character offsets: offset arithmetic
 * is main's job and is a common source of stalled or invalid model output.
 */
export const FeedbackModelIssueSchema = z.object({
  ...FeedbackIssueContentFields,
  occurrence: z
    .number()
    .int()
    .positive()
    .describe('1 for the first identical quote, 2 for the second, and so on.')
})
export type FeedbackModelIssue = z.infer<typeof FeedbackModelIssueSchema>

/** Revision checks only: a remaining prior issue echoes its app id. */
export const RevisionModelIssueSchema = FeedbackModelIssueSchema.extend({
  priorIssueId: z
    .string()
    .min(1)
    .optional()
    .describe('The id from the prior report when this issue is still open; absent for new errors.')
})
export type RevisionModelIssue = z.infer<typeof RevisionModelIssueSchema>

/** What main resolves from one model issue: no occurrence, exact offsets. */
export const FeedbackIssueSchema = z.object(FeedbackIssueFields).superRefine(checkSpan)
export type FeedbackIssue = z.infer<typeof FeedbackIssueSchema>

/** The stored issue: the model's issue plus an app-assigned, addressable id. */
export const IssueSchema = z
  .object({ ...FeedbackIssueFields, id: z.string().min(1) })
  .superRefine(checkSpan)
export type Issue = z.infer<typeof IssueSchema>

export type FeedbackAnchorResult =
  | { ok: true; issues: FeedbackIssue[] }
  | { ok: false; reason: 'quote-not-found' | 'occurrence-out-of-range' }

/**
 * Resolve exact quotes to document spans. Occurrences are counted from the
 * first non-overlapping match, so occurrence 2 means the second identical
 * quote. Main never trusts model-computed indices.
 */
export function anchorFeedbackIssues(
  issues: readonly FeedbackModelIssue[],
  text: string
): FeedbackAnchorResult {
  const anchored: FeedbackIssue[] = []

  for (const issue of issues) {
    if (issue.quote.length === 0) return { ok: false, reason: 'quote-not-found' }

    let start = -1
    let from = 0
    for (let seen = 1; seen <= issue.occurrence; seen += 1) {
      start = text.indexOf(issue.quote, from)
      if (start < 0) {
        return {
          ok: false,
          reason: seen === 1 ? 'quote-not-found' : 'occurrence-out-of-range'
        }
      }
      from = start + issue.quote.length
    }

    anchored.push({
      quote: issue.quote,
      category: issue.category,
      suggestedFix: issue.suggestedFix,
      explanationL1: issue.explanationL1,
      start,
      end: start + issue.quote.length
    })
  }

  return { ok: true, issues: anchored }
}

/**
 * The structured-output schema the model is called with. `estimatedLevel` is a
 * bare level code because a small model should not have to repeat the scale;
 * main validates it against the profile framework and attaches the framework.
 */
export const FeedbackOutputSchema = z.object({
  issues: z.array(FeedbackModelIssueSchema),
  /** Overall note shown in the inspector popover; capped so it stays scannable. */
  summaryL1: z
    .string()
    .trim()
    .min(1)
    .max(FEEDBACK_SUMMARY_MAX_CHARS)
    .describe('A real overall note in the learner’s first language, never a language label.'),
  /** Informative only — never overrides the profile's self-selected level. */
  estimatedLevel: z
    .string()
    .trim()
    .min(1)
    .describe('One code from the profile framework’s scale, never a CEFR code for another scale.')
})
export type FeedbackOutput = z.infer<typeof FeedbackOutputSchema>

/**
 * A revision check's model payload. Every prior issue is addressed exactly
 * once: resolved in `resolvedIssueIds`, or quoted again in `issues` with its
 * `priorIssueId`. New clear errors carry no `priorIssueId`.
 */
export const RevisionFeedbackOutputSchema = z.object({
  issues: z.array(RevisionModelIssueSchema),
  resolvedIssueIds: z
    .array(z.string().min(1))
    .default([])
    .describe(
      'Every prior issue id whose exact quote no longer occurs, including every id when this check found no new errors.'
    ),
  summaryL1: z
    .string()
    .trim()
    .min(1)
    .max(FEEDBACK_SUMMARY_MAX_CHARS)
    .describe('A real overall note in the learner’s first language.'),
  estimatedLevel: z.string().trim().min(1).describe('One code from the profile framework’s scale.')
})
export type RevisionFeedbackOutput = z.infer<typeof RevisionFeedbackOutputSchema>

/** Output after main has validated and attached the profile's framework. */
export const FeedbackDraftSchema = z.object({
  issues: z.array(FeedbackIssueSchema),
  summaryL1: z.string().trim().min(1).max(FEEDBACK_SUMMARY_MAX_CHARS),
  estimatedLevel: LevelRefSchema
})
export type FeedbackDraft = z.infer<typeof FeedbackDraftSchema>

/** The settled report stored on a document version. */
export const FeedbackSchema = z.object({
  issues: z.array(IssueSchema),
  summaryL1: z.string().trim().min(1).max(FEEDBACK_SUMMARY_MAX_CHARS),
  estimatedLevel: LevelRefSchema
})
export type Feedback = z.infer<typeof FeedbackSchema>

const ImprovementNoteSchema = z
  .string()
  .trim()
  .min(1)
  .max(IMPROVEMENT_NOTE_MAX_CHARS)
  .describe('A concrete teaching note in the learner’s first language.')

/**
 * Mode 2's model payload: one complete improved essay and zero or more concrete
 * teaching notes in the learner's L1. It carries no issue list, so improvement
 * can never file a mistake, a stat, or a drill record.
 */
export const ImprovementOutputSchema = z.object({
  improvedText: z
    .string()
    .trim()
    .min(1)
    .max(IMPROVEMENT_TEXT_MAX_CHARS)
    .describe(
      'The complete goal-level model text, preserving the draft’s full length, meaning, facts, details, stance, and voice; paragraph structure may be arranged naturally.'
    ),
  notesL1: z
    .array(ImprovementNoteSchema)
    .describe(
      'Zero or more concrete teaching notes in the learner’s first language, ordered by where each discussed change appears in the improved essay.'
    )
})
export type ImprovementOutput = z.infer<typeof ImprovementOutputSchema>

/** The stored improvement on an immutable version. Never auto-applied. */
export const ImprovementSchema = z.object({
  text: z.string().trim().min(1),
  notesL1: z.array(ImprovementNoteSchema),
  /** The learner's self-selected goal level at run time. */
  goalLevel: LevelRefSchema,
  /** Notes withheld because their quotes exist in neither the draft nor the text. */
  notesWithheld: z.number().int().nonnegative().optional(),
  /**
   * Optional guidance the learner gave to a re-run, kept so the version explains
   * why it was generated. Any language; legacy versions omit it.
   */
  reason: z.string().trim().min(1).max(IMPROVEMENT_REASON_MAX_CHARS).optional()
})
export type Improvement = z.infer<typeof ImprovementSchema>

/**
 * The optional re-run guidance in any language: trim it, treat whitespace as
 * absent, and cap it to the schema's 200-character limit without splitting a
 * surrogate pair. It is never language-checked — the learner may steer in any
 * language they choose.
 */
export function normalizeImprovementReason(reason: string | null | undefined): string | undefined {
  if (reason === null || reason === undefined) return undefined
  const trimmed = reason.trim()
  if (trimmed.length === 0) return undefined
  const capped = trimmed.slice(0, IMPROVEMENT_REASON_MAX_CHARS)
  // A trailing high surrogate would make the stored value malformed.
  return /[\uD800-\uDBFF]$/u.test(capped) ? capped.slice(0, -1) : capped
}

/**
 * Validates the model's bare code inside the profile's scale and attaches the
 * framework. A cross-framework answer (e.g. N3 on an HSK profile) is an
 * invalid output, never silently coerced.
 */
export function attachFramework(
  output: Pick<FeedbackOutput, 'summaryL1' | 'estimatedLevel'> & { issues: FeedbackIssue[] },
  framework: FrameworkId
): FeedbackDraft {
  const scale = frameworkById(framework)
  if (!scale.levels.some((level) => level.code === output.estimatedLevel)) {
    throw new Error('estimated-level-invalid')
  }
  return {
    issues: output.issues,
    summaryL1: output.summaryL1,
    estimatedLevel: { framework, level: output.estimatedLevel }
  }
}

/**
 * Main assigns every issue id, so a model cannot collide or reuse one. Ids are
 * only unique within the version; the journal addresses an issue by
 * `documentVersionId + issue.id`.
 */
export function assignIssueIds(draft: FeedbackDraft, newId: () => string): Feedback {
  return {
    ...draft,
    issues: draft.issues.map((issue) => ({ ...issue, id: newId() }))
  }
}

export type IssueSpan = Pick<FeedbackIssue, 'quote' | 'start' | 'end'>

export type SpanValidation =
  { ok: true } | { ok: false; reason: 'span-out-of-range' | 'quote-mismatch' }

/**
 * A report must anchor exactly: every span lies inside the reviewed text and
 * `text.slice(start, end)` equals the quote. There is no silent repair pass
 * (docs/design/llm-call-states.md); a mismatch is an `invalid` failure.
 */
export function validateIssueSpans(issues: readonly IssueSpan[], text: string): SpanValidation {
  for (const issue of issues) {
    if (issue.start < 0 || issue.end > text.length || issue.end <= issue.start) {
      return { ok: false, reason: 'span-out-of-range' }
    }
    if (text.slice(issue.start, issue.end) !== issue.quote) {
      return { ok: false, reason: 'quote-mismatch' }
    }
  }
  return { ok: true }
}

/** A framework-qualified display label, e.g. `CEFR B2`, `JLPT N2`, `HSK 5`. */
export function estimatedLevelLabel(level: LevelRef, language: 'zh' | 'en'): string {
  const framework = frameworkById(level.framework)
  const entry = framework.levels.find((candidate) => candidate.code === level.level)
  if (!entry) return `${framework.name} ${level.level}`
  if (framework.id === 'cefr') return `${framework.name} ${entry.label[language]}`
  return entry.label[language]
}
