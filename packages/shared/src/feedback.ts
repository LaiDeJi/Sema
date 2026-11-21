import { z } from 'zod'

/**
 * Structured feedback contract (packages/shared).
 * Categories are free-form because the LLM derives them per language pair —
 * never hard-code an English-grammar taxonomy here.
 *
 * `estimatedLevel` is still CEFR-only on this branch; #20 reshapes it to the
 * framework-scoped `{ framework, level }` reference.
 */
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type CefrLevel = (typeof CEFR_LEVELS)[number]

export const IssueSchema = z.object({
  id: z.string(),
  /** The exact text the issue covers; used for display and revision drills. */
  quote: z.string(),
  /** Character span into the document text. */
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  /** Category name written in the user's L1 (e.g. 时态, article usage in Chinese). */
  category: z.string(),
  suggestedFix: z.string(),
  /** Explanation in the user's L1. */
  explanationL1: z.string()
})
export type Issue = z.infer<typeof IssueSchema>

export const FeedbackSchema = z.object({
  issues: z.array(IssueSchema),
  /** Overall note shown in the inspector popover; capped so it stays scannable. */
  summaryL1: z.string().max(200),
  /** Informative only — never overrides the profile's self-selected level. */
  estimatedLevel: z.enum(CEFR_LEVELS)
})
export type Feedback = z.infer<typeof FeedbackSchema>
