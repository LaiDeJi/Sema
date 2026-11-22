import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { streamObject } from 'ai'
import {
  FeedbackOutputSchema,
  RESERVED_REQUEST_BODY_KEYS,
  type ConnectionQuirks,
  type FeedbackOutput
} from '@sema/shared'

/**
 * The AI-SDK provider factory for feedback (docs/design/llm-call-states.md,
 * docs/design/settings.md:136-154).
 *
 * One provider instance per run, built from the snapshot main took at run
 * start: the record, its resolved endpoint, and the key read from safeStorage.
 * `resolvedBaseUrl ?? baseUrl`; advanced headers/request body/provider options
 * are applied as data; the quirk is applied last. An in-flight run is never
 * retargeted — a retry is a new run over a fresh snapshot.
 */
export interface ProviderSnapshot {
  /** Display-only; the adapter key is always `sema`. */
  name: string
  baseUrl: string
  resolvedBaseUrl: string | null
  modelId: string
  apiKey: string | null
  headers?: Record<string, string>
  requestBody?: Record<string, unknown>
  providerOptions?: Record<string, unknown>
  quirks?: ConnectionQuirks
}

/** Reserved request-body keys the app owns; #30 rejects them on save too. */
const RESERVED_BODY_KEYS = new Set<string>(RESERVED_REQUEST_BODY_KEYS)

export interface ProviderSettings {
  baseURL: string
  apiKey?: string
  headers?: Record<string, string>
  supportsStructuredOutputs: boolean
  providerOptions?: Record<string, unknown>
  transformRequestBody: (args: Record<string, unknown>) => Record<string, unknown>
}

/**
 * Pure settings seam: the adapter key is `sema`, so provider options travel as
 * `{ sema: ... }`. Body extras are shallow-merged but cannot take a reserved
 * key; `no-response-format` deletes `response_format` after the merge.
 */
export function providerSettingsFor(snapshot: ProviderSnapshot): ProviderSettings {
  const extras: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(snapshot.requestBody ?? {})) {
    if (!RESERVED_BODY_KEYS.has(key)) extras[key] = value
  }

  return {
    baseURL: snapshot.resolvedBaseUrl ?? snapshot.baseUrl,
    ...(snapshot.apiKey !== null ? { apiKey: snapshot.apiKey } : {}),
    ...(snapshot.headers !== undefined ? { headers: snapshot.headers } : {}),
    supportsStructuredOutputs: snapshot.quirks !== 'json-object',
    ...(snapshot.providerOptions !== undefined
      ? { providerOptions: { sema: snapshot.providerOptions } }
      : {}),
    transformRequestBody: (args) => {
      const merged = { ...args, ...extras }
      // The quirk is applied last: it replaces or removes whatever the extras
      // or the adapter put there.
      if (snapshot.quirks === 'json-object') {
        merged['response_format'] = { type: 'json_object' }
      } else if (snapshot.quirks === 'no-response-format') {
        delete merged['response_format']
      }
      return merged
    }
  }
}

export interface FeedbackStreamInput {
  system: string
  prompt: string
  signal: AbortSignal
  /** A content byte arrived; resets the 45 s zero-bytes timeout. */
  onBytes: () => void
  /** A partial structured object; used only to count `issuesReceived`. */
  onPartial: (partial: unknown) => void
}

export interface FeedbackProvider {
  stream(input: FeedbackStreamInput): Promise<FeedbackOutput>
}
export interface StreamObjectOptionsLike {
  model: unknown
  schema: unknown
  system: string
  prompt: string
  abortSignal: AbortSignal
  maxRetries: number
  /** The engine logs the error; the adapter's console echo is silenced. */
  onError?: () => void
  providerOptions?: Record<string, unknown>
}

export interface StreamObjectPartLike {
  type: string
  [key: string]: unknown
}

export interface StreamObjectResultLike {
  fullStream: AsyncIterable<StreamObjectPartLike>
  object: Promise<unknown>
}

export type StreamObjectLike = (options: StreamObjectOptionsLike) => StreamObjectResultLike

export interface ProviderDeps {
  /** Injected in tests; the real adapter uses AI SDK v7 `streamObject`. */
  streamObject?: StreamObjectLike
}

export interface ObjectStreamInput {
  system: string
  prompt: string
  signal: AbortSignal
  /** A content byte arrived; resets the 45 s zero-bytes timeout. */
  onBytes: () => void
  /** Optional partial structured object, for a surface that counts as it goes. */
  onPartial?: (partial: unknown) => void
}

/** One structured-output request over a run-start provider snapshot. */
export interface ObjectStream {
  stream(input: ObjectStreamInput): Promise<unknown>
}

/**
 * The shared structured-output adapter. Every surface uses it so the quirks,
 * headers, request-body extras, no-retry rule, and stream handling stay in one
 * place. The caller parses the terminal object with its own schema.
 */
export function createObjectStream(
  snapshot: ProviderSnapshot,
  schema: unknown,
  deps: ProviderDeps = {}
): ObjectStream {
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
    async stream(input) {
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
        if (part.type === 'text-delta') {
          input.onBytes()
        } else if (part.type === 'object') {
          input.onPartial?.(part['object'])
        } else if (part.type === 'error') {
          throw part['error']
        }
      }

      return await objectPromise
    }
  }
}

/**
 * Consumes the shared object stream once: text deltas reset the timeout,
 * partial objects drive the count, and the terminal object is validated again.
 * The adapter never retries on its own (`maxRetries: 0`); a retry is a new
 * user-initiated run.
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
