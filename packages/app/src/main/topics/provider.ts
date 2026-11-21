import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { streamObject } from 'ai'
import { TopicGenerationOutputSchema, type TopicGenerationOutput } from '@sema/shared'
import {
  providerSettingsFor,
  type ProviderSnapshot,
  type StreamObjectLike
} from '../feedback/provider'

/**
 * The AI-SDK provider factory for topic generation. It shares the feedback
 * adapter's settings seam: one provider instance per run, built from the
 * snapshot main took at start, with advanced headers/body/provider options and
 * the connection's structured-output quirk applied as data.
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

export interface TopicsProviderDeps {
  /** Injected in tests; the real adapter uses AI SDK v7 `streamObject`. */
  streamObject?: StreamObjectLike
}

export function createTopicsProvider(
  snapshot: TopicsProviderSnapshot,
  deps: TopicsProviderDeps = {}
): TopicsProvider {
  const settings = providerSettingsFor(snapshot)
  const provider = createOpenAICompatible({
    name: 'sema',
    baseURL: settings.baseURL,
    ...(settings.apiKey !== undefined ? { apiKey: settings.apiKey } : {}),
    ...(settings.headers !== undefined ? { headers: settings.headers } : {}),
    supportsStructuredOutputs: settings.supportsStructuredOutputs,
    transformRequestBody: settings.transformRequestBody
  })
  const stream: StreamObjectLike =
    deps.streamObject ?? (streamObject as unknown as StreamObjectLike)

  return {
    async generate(input) {
      const result = stream({
        model: provider.chatModel(snapshot.modelId),
        schema: TopicGenerationOutputSchema,
        system: input.system,
        prompt: input.prompt,
        abortSignal: input.signal,
        maxRetries: 0,
        onError: () => {},
        ...(settings.providerOptions !== undefined
          ? { providerOptions: settings.providerOptions }
          : {})
      })

      // The object promise can reject while the stream is still unwinding; mark
      // it handled now and await it below.
      const objectPromise = result.object
      void objectPromise.catch(() => {})

      for await (const part of result.fullStream) {
        if (part.type === 'text-delta') {
          input.onBytes()
        } else if (part.type === 'object') {
          // Structured partials are still provider bytes; they never render.
          input.onBytes()
        } else if (part.type === 'error') {
          throw part['error']
        }
      }

      return TopicGenerationOutputSchema.parse(await objectPromise)
    }
  }
}
