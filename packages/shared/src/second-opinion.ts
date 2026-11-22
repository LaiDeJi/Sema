import { z } from 'zod'
import { JournalExclusionOutcomeSchema, type JournalExclusionOutcome } from './journal'
import { RunFailureSchema } from './run'

/**
 * The one lightweight second-opinion run (#9, #25), in the shared run frame
 * (docs/design/llm-call-states.md).
 *
 * It is status-only, cancellable, and settles exactly once as 认同 / 坚持 /
 * 不可用. These are the same three outcomes an exclusion event records, so the
 * decision survives restart replay. There is deliberately no field for the
 * sentence, prompt, key, or raw provider message: the renderer sends only the
 * event id and receives this envelope.
 */
export const SECOND_OPINION_STATUSES = ['running', 'settled', 'cancelled'] as const
export type SecondOpinionStatus = (typeof SECOND_OPINION_STATUSES)[number]

export const SecondOpinionStateSchema = z
  .object({
    runId: z.string().min(1),
    profileId: z.string().min(1),
    /** The `issue` event being checked; nothing else crosses the bridge. */
    eventId: z.string().min(1),
    status: z.enum(SECOND_OPINION_STATUSES),
    elapsedMs: z.number().int().nonnegative(),
    /** True once the run passed the shared slow threshold. */
    slow: z.boolean(),
    /** Set only by a settle; `unavailable` is a settled outcome, not a failure UI. */
    outcome: JournalExclusionOutcomeSchema.nullable(),
    /** The short L1 reason from a `disagreed` settle. */
    reasonL1: z.string().nullable(),
    /** Renderer-safe failure kind; the provider's raw text stays in the log. */
    failure: RunFailureSchema.nullable()
  })
  .strict()
  .superRefine((state, ctx) => {
    if (state.status === 'settled' && state.outcome === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'a settled second opinion needs an outcome',
        path: ['outcome']
      })
    }
    if (state.status !== 'settled' && state.outcome !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'only a settled second opinion carries an outcome',
        path: ['outcome']
      })
    }
    if (state.reasonL1 !== null && state.outcome !== 'disagreed') {
      ctx.addIssue({
        code: 'custom',
        message: 'only a disagreement carries an L1 reason',
        path: ['reasonL1']
      })
    }
  })
export type SecondOpinionState = z.infer<typeof SecondOpinionStateSchema>

/**
 * The model's only output. `agrees` is the opinion; `reasonL1` is written in the
 * profile's L1 and required only when the model disagrees.
 */
export const SecondOpinionOutputSchema = z.object({
  agrees: z.boolean(),
  reasonL1: z.string().trim().max(200).optional()
})
export type SecondOpinionOutput = z.infer<typeof SecondOpinionOutputSchema>

export interface SecondOpinionVerdict {
  outcome: Extract<JournalExclusionOutcome, 'agreed' | 'disagreed'>
  reasonL1: string | null
}

/** Pure mapping from model output to the two successful settle outcomes. */
export function secondOpinionVerdict(output: SecondOpinionOutput): SecondOpinionVerdict {
  if (output.agrees) return { outcome: 'agreed', reasonL1: null }
  const reason = output.reasonL1?.trim() ?? ''
  return { outcome: 'disagreed', reasonL1: reason.length > 0 ? reason : null }
}
