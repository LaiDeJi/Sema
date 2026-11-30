import {
  FeedbackOutputSchema,
  ImprovementOutputSchema,
  RevisionFeedbackOutputSchema,
  type FeedbackOutput,
  type ImprovementOutput,
  type RevisionFeedbackOutput
} from '@sema/shared'
import {
  createObjectStream,
  type ObjectStreamInput,
  type ProviderDeps,
  type ProviderSnapshot
} from '../llm/provider'

/**
 * The three studio schemas over the shared structured-output adapter
 * (docs/design/llm-call-states.md). The adapter, settings, no-retry rule, and
 * provider cache live in `main/llm`; nothing provider-shaped stays here.
 */
export type FeedbackStreamInput = ObjectStreamInput

export type StudioRunOutput = FeedbackOutput | RevisionFeedbackOutput | ImprovementOutput

export interface FeedbackProvider {
  stream(input: FeedbackStreamInput): Promise<StudioRunOutput>
}

/**
 * Consumes the shared object stream once and validates the terminal object
 * again. The adapter never retries on its own (`maxRetries: 0`); a retry is a
 * new user-initiated run.
 */
export function createFeedbackProvider(
  snapshot: ProviderSnapshot,
  deps: ProviderDeps = {}
): FeedbackProvider {
  const stream = createObjectStream(snapshot, FeedbackOutputSchema, deps)
  return {
    async stream(input) {
      return FeedbackOutputSchema.parse(await stream.stream(input))
    }
  }
}

export function createRevisionProvider(
  snapshot: ProviderSnapshot,
  deps: ProviderDeps = {}
): FeedbackProvider {
  const stream = createObjectStream(snapshot, RevisionFeedbackOutputSchema, deps)
  return {
    async stream(input) {
      return RevisionFeedbackOutputSchema.parse(await stream.stream(input))
    }
  }
}

export function createImprovementProvider(
  snapshot: ProviderSnapshot,
  deps: ProviderDeps = {}
): FeedbackProvider {
  const stream = createObjectStream(snapshot, ImprovementOutputSchema, deps)
  return {
    async stream(input) {
      return ImprovementOutputSchema.parse(await stream.stream(input))
    }
  }
}
