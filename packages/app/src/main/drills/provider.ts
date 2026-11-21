import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { streamObject } from 'ai'
import {
  DrillGenerationOutputSchema,
  DrillJudgeOutputSchema,
  type DrillGenerationOutput,
  type DrillJudgement
} from '@sema/shared'
import {
  providerSettingsFor,
  type ProviderSnapshot,
  type StreamObjectLike
} from '../feedback/provider'

/**
 * The AI-SDK adapter for drills (docs/design/llm-call-states.md:223-226).
 *
 * Generation and judging share the feedback provider's settings seam — one
 * endpoint snapshot per run, advanced headers/body/options applied as data, and
 * `maxRetries: 0`. The stream is consumed once: text deltas reset the zero-byte
 * timeout, partial objects feed the generation count, and the terminal object
 * is validated again. Failures are mapped by the drill service, never here.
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

export interface DrillProviderDeps {
  streamObject?: StreamObjectLike
}

export function createDrillProvider(
  snapshot: ProviderSnapshot,
  deps: DrillProviderDeps = {}
): DrillProvider {
  const settings = providerSettingsFor(snapshot)
  const stream: StreamObjectLike =
    deps.streamObject ?? (streamObject as unknown as StreamObjectLike)
  const provider = createOpenAICompatible({
    name: 'sema',
    baseURL: settings.baseURL,
    ...(settings.apiKey !== undefined ? { apiKey: settings.apiKey } : {}),
    ...(settings.headers !== undefined ? { headers: settings.headers } : {}),
    supportsStructuredOutputs: settings.supportsStructuredOutputs,
    transformRequestBody: settings.transformRequestBody
  })

  async function streamWith<T>(
    input: DrillStreamInput,
    schema: unknown,
    parse: (value: unknown) => T
  ): Promise<T> {
    const result = stream({
      model: provider.chatModel(snapshot.modelId),
      schema,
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
      if (part.type === 'text-delta') input.onBytes()
      else if (part.type === 'object') input.onPartial(part['object'])
      else if (part.type === 'error') throw part['error']
    }

    return parse(await objectPromise)
  }

  return {
    generate: (input) =>
      streamWith(input, DrillGenerationOutputSchema, (value) =>
        DrillGenerationOutputSchema.parse(value)
      ),
    judge: (input) =>
      streamWith(input, DrillJudgeOutputSchema, (value) => DrillJudgeOutputSchema.parse(value))
  }
}
