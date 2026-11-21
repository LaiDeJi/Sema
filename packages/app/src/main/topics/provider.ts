import { TopicGenerationOutputSchema, type TopicGenerationOutput } from '@sema/shared'
import { createObjectStream, type ProviderDeps, type ProviderSnapshot } from '../feedback/provider'

/**
 * The topic provider uses the shared structured-output adapter, so the quirks,
 * headers, request-body extras, no-retry rule, and stream handling stay in one
 * place. It parses the terminal object with the topic schema.
 */
export type TopicsProviderSnapshot = ProviderSnapshot

export interface TopicsGenerateInput {
  system: string
  prompt: string
  signal: AbortSignal
  /** Any content byte arrived; resets the topic run's zero-bytes timeout. */
  onBytes: () => void
}

export interface TopicsProvider {
  generate(input: TopicsGenerateInput): Promise<TopicGenerationOutput>
}

export type TopicsProviderDeps = ProviderDeps

export function createTopicsProvider(
  snapshot: TopicsProviderSnapshot,
  deps: TopicsProviderDeps = {}
): TopicsProvider {
  const stream = createObjectStream(snapshot, TopicGenerationOutputSchema, deps)

  return {
    async generate(input) {
      return TopicGenerationOutputSchema.parse(await stream.stream(input))
    }
  }
}
