import { z } from 'zod'
import { LevelRefSchema, frameworkById, type FrameworkId, type LevelRef } from './levels'

/**
 * Structured feedback contract (docs/design/llm-call-states.md,
 * docs/design/feedback-studio.md, docs/design/journal-stats.md).
 *
 * Categories are free-form because the LLM derives them per language pair —
 * never hard-code an English-grammar taxonomy here. `estimatedLevel` is always
 * framework-qualified in a settled report; the model's bare code is validated
 * against the profile's framework in main.
 */

const FeedbackIssueContentFields = {
  /** The exact text the issue covers; used for display and revision drills. */
  quote: z.string().min(1),
  /** Category name written in the user's L1 (e.g. 时态, article usage in Chinese). */
  category: z
    .string()
    .trim()
    .min(1)
    .describe('A short category name in the learner’s first language, never the language name.'),
  suggestedFix: z.string(),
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
  occurrence: z.number().int().positive()
})
export type FeedbackModelIssue = z.infer<typeof FeedbackModelIssueSchema>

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
    .max(200)
    .describe('A real overall note in the learner’s first language, never a language label.'),
  /** Informative only — never overrides the profile's self-selected level. */
  estimatedLevel: z.string().trim().min(1)
})
export type FeedbackOutput = z.infer<typeof FeedbackOutputSchema>

/** Output after main has validated and attached the profile's framework. */
export const FeedbackDraftSchema = z.object({
  issues: z.array(FeedbackIssueSchema),
  summaryL1: z.string().trim().min(1).max(200),
  estimatedLevel: LevelRefSchema
})
export type FeedbackDraft = z.infer<typeof FeedbackDraftSchema>

/** The settled report stored on a document version. */
export const FeedbackSchema = z.object({
  issues: z.array(IssueSchema),
  summaryL1: z.string().trim().min(1).max(200),
  estimatedLevel: LevelRefSchema
})
export type Feedback = z.infer<typeof FeedbackSchema>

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
