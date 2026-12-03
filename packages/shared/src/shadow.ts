import { z } from 'zod'
import { IMPROVEMENT_NOTE_MAX_CHARS, IMPROVEMENT_TEXT_MAX_CHARS } from './feedback'
import type { RunFailure } from './run'

/**
 * 自己写一遍's opt-in judgement (the activity is user-facing as "Write your own
 * version"; "shadow" is only the internal name). It judges the learner's whole
 * version against the goal-level exemplar and returns a verdict plus one L1
 * note. There is deliberately no field for a rewrite or corrected text, so the
 * judgement can never become an applied suggestion.
 */
export const SHADOW_VERDICTS = ['atGoal', 'closeToGoal', 'notYetAtGoal'] as const
export type ShadowVerdict = (typeof SHADOW_VERDICTS)[number]
export const ShadowVerdictSchema = z.enum(SHADOW_VERDICTS)

export const SHADOW_NOTE_MAX_CHARS = IMPROVEMENT_NOTE_MAX_CHARS

export const ShadowJudgementSchema = z
  .object({
    verdict: ShadowVerdictSchema.describe(
      'atGoal for a complete goal-level text, closeToGoal when solid but clearly short of the goal, notYetAtGoal when far from it.'
    ),
    noteL1: z
      .string()
      .trim()
      .min(1)
      .max(SHADOW_NOTE_MAX_CHARS)
      .describe('One short note in the learner’s first language explaining the verdict.')
  })
  .strict()
export type ShadowJudgement = z.infer<typeof ShadowJudgementSchema>

/** The same target-language text limit as an improvement's model text. */
export const SHADOW_ATTEMPT_MAX_CHARS = IMPROVEMENT_TEXT_MAX_CHARS
export const ShadowAttemptSchema = z.string().trim().min(1).max(SHADOW_ATTEMPT_MAX_CHARS)

export const SHADOW_JUDGE_STATUSES = ['running', 'judged', 'cancelled', 'failed'] as const
export type ShadowJudgeStatus = (typeof SHADOW_JUDGE_STATUSES)[number]

/**
 * The renderer-safe judgement run. It carries no attempt, prompt, key, or raw
 * provider message. `judged` is the only status with a judgement; `failed` is
 * the only status with a failure.
 */
export interface ShadowJudgeState {
  runId: string
  profileId: string
  documentVersionId: string
  status: ShadowJudgeStatus
  slow: boolean
  judgement: ShadowJudgement | null
  failure: RunFailure | null
}
