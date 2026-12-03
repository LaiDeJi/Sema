import { ShadowJudgementSchema, type ShadowJudgement } from '@sema/shared'
import { createObjectStream, type ProviderDeps, type ProviderSnapshot } from '../llm/provider'
import type { ShadowJudgeProvider } from './run-controller'

/**
 * 自己写一遍's judgement provider: the shared OpenAI-compatible object stream,
 * one strict verdict/note schema, and the run-start snapshot. It writes nothing;
 * the controller maps success and failure to the run's terminal state.
 */
export function createShadowJudgeProvider(
  snapshot: ProviderSnapshot,
  deps: ProviderDeps = {}
): ShadowJudgeProvider {
  const stream = createObjectStream(snapshot, ShadowJudgementSchema, deps)

  return {
    async stream(input): Promise<ShadowJudgement> {
      return ShadowJudgementSchema.parse(await stream.stream(input))
    }
  }
}
