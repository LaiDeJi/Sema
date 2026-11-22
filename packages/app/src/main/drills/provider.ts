import {
  DrillGenerationOutputSchema,
  DrillJudgeOutputSchema,
  type DrillGenerationOutput,
  type DrillJudgement
} from '@sema/shared'
import { createObjectStream, type ProviderDeps, type ProviderSnapshot } from '../llm/provider'

/**
 * The drills adapter (docs/design/llm-call-states.md:223-226).
 *
 * Generation and judging share the one structured-output adapter, so the
 * endpoint snapshot, quirks, advanced data, no-retry rule, and provider cache
 * stay in `main/llm`. The stream is consumed once; the terminal object is
 * validated again. Failures are mapped by the drill service, never here.
 */
export interface DrillStreamInput {
  system: string
  prompt: string
  signal: AbortSignal
  onBytes: () => void
  onPartial: (partial: unknown) => void
}

export interface DrillProvider {
  generate(input: DrillStreamInput): Promise<DrillGenerationOutput>
  judge(input: DrillStreamInput): Promise<DrillJudgement>
}

export type DrillProviderDeps = ProviderDeps

export function createDrillProvider(
  snapshot: ProviderSnapshot,
  deps: DrillProviderDeps = {}
): DrillProvider {
  const generation = createObjectStream(snapshot, DrillGenerationOutputSchema, deps)
  const judging = createObjectStream(snapshot, DrillJudgeOutputSchema, deps)

  return {
    async generate(input) {
      return DrillGenerationOutputSchema.parse(await generation.stream(input))
    },
    async judge(input) {
      return DrillJudgeOutputSchema.parse(await judging.stream(input))
    }
  }
}
