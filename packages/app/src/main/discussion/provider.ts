import { DiscussionOutputSchema, type DiscussionOutput } from '@sema/shared'
import { createObjectStream, type ProviderDeps, type ProviderSnapshot } from '../llm/provider'

/**
 * Follow-up Q&A uses the shared OpenAI-compatible object stream with one tiny
 * schema. The answer is L1 prose; nothing here rewrites the learner's text.
 */
export function createDiscussionProvider(
  snapshot: ProviderSnapshot,
  deps: ProviderDeps = {}
): DiscussionProvider {
  const stream = createObjectStream(snapshot, DiscussionOutputSchema, deps)

  return {
    async stream(input): Promise<DiscussionOutput> {
      return DiscussionOutputSchema.parse(await stream.stream(input))
    }
  }
}

export interface DiscussionProvider {
  stream(input: {
    system: string
    prompt: string
    signal: AbortSignal
    /** Provider activity arrived; resets the 45 s zero-bytes timeout. */
    onBytes: () => void
  }): Promise<DiscussionOutput>
}
