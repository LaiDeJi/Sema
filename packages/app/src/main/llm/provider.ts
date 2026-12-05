import { createHash } from 'node:crypto'
import { createOpenAICompatible, type OpenAICompatibleProvider } from '@ai-sdk/openai-compatible'
import { jsonSchema, streamObject, wrapLanguageModel } from 'ai'
import type { z } from 'zod'
import {
  RESERVED_REQUEST_BODY_KEYS,
  presetRequiredHeaders,
  stableJson,
  type ConnectionQuirks
} from '@sema/shared'
import { wireSchemaOf } from './wire-schema'

/**
 * The shared AI-SDK provider layer (docs/design/llm-call-states.md,
 * docs/design/settings.md:136-154).
 *
 * One OpenAI-compatible instance is kept per configured provider — base URL,
 * advanced data, quirk, and the key read at run start. A changed key or config
 * gets a new instance; an in-flight run keeps the adapter it started with, so a
 * Settings save never retargets it. The key is passed as a function, never
 * captured as a literal.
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
  /**
   * Per-run id that preset `run-session` header rules materialize from
   * (e.g. OpenCode Go's `x-opencode-session`). One id per run = one
   * conversation, which is what the endpoint asks for.
   */
  runSessionId?: string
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

  const baseURL = snapshot.resolvedBaseUrl ?? snapshot.baseUrl
  // A preset can require headers the endpoint refuses without (OpenCode Go's
  // session header). The connection's own headers win: same-name matching is
  // case-insensitive, so a user-set header keeps its exact spelling and value.
  const required = presetRequiredHeaders(
    baseURL,
    snapshot.runSessionId !== undefined ? { runSessionId: snapshot.runSessionId } : {},
    snapshot.headers
  )
  const headers = { ...(snapshot.headers ?? {}), ...required }

  return {
    baseURL,
    ...(snapshot.apiKey !== null ? { apiKey: snapshot.apiKey } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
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

type Adapter = OpenAICompatibleProvider

/** Bounded LRU: identical configurations reuse one instance. */
const MAX_CACHED_PROVIDERS = 8
const providerCache = new Map<string, Adapter>()

/** The key is part of the identity: a rotated key must get a new instance. */
function providerFingerprint(snapshot: ProviderSnapshot): string {
  const settings = providerSettingsFor(snapshot)
  return stableJson({
    baseURL: settings.baseURL,
    headers: settings.headers ?? null,
    requestBody: snapshot.requestBody ?? null,
    providerOptions: snapshot.providerOptions ?? null,
    quirks: snapshot.quirks ?? null,
    apiKey:
      snapshot.apiKey === null ? null : createHash('sha256').update(snapshot.apiKey).digest('hex')
  })
}

/**
 * The one adapter factory every surface goes through. `apiKey` is a function
 * over the run-start key, as the provider contract requires; because the key
 * is also in the fingerprint, a rotation cannot leak into an older instance.
 */
export function providerFor(snapshot: ProviderSnapshot): Adapter {
  const fingerprint = providerFingerprint(snapshot)
  const cached = providerCache.get(fingerprint)
  if (cached) {
    // Refresh LRU order.
    providerCache.delete(fingerprint)
    providerCache.set(fingerprint, cached)
    return cached
  }

  const settings = providerSettingsFor(snapshot)
  const provider = createOpenAICompatible({
    name: 'sema',
    baseURL: settings.baseURL,
    ...(snapshot.apiKey !== null ? { apiKey: () => snapshot.apiKey ?? '' } : {}),
    ...(settings.headers !== undefined ? { headers: settings.headers } : {}),
    supportsStructuredOutputs: settings.supportsStructuredOutputs,
    transformRequestBody: settings.transformRequestBody
  })

  providerCache.set(fingerprint, provider)
  while (providerCache.size > MAX_CACHED_PROVIDERS) {
    const oldest = providerCache.keys().next().value
    if (oldest === undefined) break
    providerCache.delete(oldest)
  }
  return provider
}

/** Test seam: resets the session cache between cases. */
export function clearProviderCache(): void {
  providerCache.clear()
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
  /** Provider activity arrived, visible or hidden reasoning; resets the 45 s window. */
  onBytes: () => void
  /** Optional partial structured object, for a surface that counts as it goes. */
  onPartial?: (partial: unknown) => void
  /** Safe run metadata: the terminal provider reason, never the content. */
  onFinishReason?: (reason: string | null) => void
}

/** One structured-output request over a run-start provider snapshot. */
export interface ObjectStream {
  stream(input: ObjectStreamInput): Promise<unknown>
}

type StreamPartOf<T> = T extends ReadableStream<infer Part> ? Part : never

/**
 * A raw provider part that `streamObject` filters out. Reasoning is the one
 * that matters for the zero-bytes window: a thinking model can spend the whole
 * window there before it exposes any JSON text. Visible text and object parts
 * are counted by the public stream below.
 */
function isHiddenResponseActivity(part: { type: string }): boolean {
  return (
    part.type === 'reasoning-delta' ||
    part.type === 'tool-input-delta' ||
    part.type === 'raw' ||
    part.type === 'ping'
  )
}

/**
 * The shared structured-output adapter. Every surface uses it so the quirks,
 * headers, request-body extras, no-retry rule, and stream handling stay in one
 * place. The caller parses the terminal object with its own schema.
 */
export function createObjectStream(
  snapshot: ProviderSnapshot,
  schema: z.ZodType,
  deps: ProviderDeps = {}
): ObjectStream {
  const settings = providerSettingsFor(snapshot)
  const provider = providerFor(snapshot)
  const stream: StreamObjectLike =
    deps.streamObject ?? (streamObject as unknown as StreamObjectLike)
  // The callers re-validate the terminal object, so the wire needs no validate.
  const wireSchema = wireSchemaOf(schema)

  return {
    async stream(input) {
      const model = wrapLanguageModel({
        model: provider.chatModel(snapshot.modelId),
        middleware: {
          specificationVersion: 'v4',
          wrapStream: async ({ doStream }) => {
            const { stream: source, ...rest } = await doStream()
            type SourcePart = StreamPartOf<typeof source>
            const stream = source.pipeThrough(
              new TransformStream<SourcePart, SourcePart>({
                transform(part, controller) {
                  if (isHiddenResponseActivity(part)) input.onBytes()
                  controller.enqueue(part)
                }
              })
            )
            return { stream, ...rest }
          }
        }
      })

      const result = stream({
        model,
        schema: jsonSchema(wireSchema),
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

      let finishReason: string | null = null
      for await (const part of result.fullStream) {
        if (part.type === 'error') throw part['error']
        // Parsed partials prove activity too; `streamObject` can expose them
        // without a raw text delta.
        if (part.type === 'text-delta' || part.type === 'object') input.onBytes()
        if (part.type === 'object') input.onPartial?.(part['object'])
        if (part.type === 'finish') {
          const reason = part['finishReason']
          finishReason = typeof reason === 'string' ? reason : null
          input.onFinishReason?.(finishReason)
        }
      }

      // A length stop means the provider cut the answer off. Even if the JSON
      // happens to parse, the content is incomplete; the run fails as invalid
      // and is never retried automatically.
      if (finishReason === 'length') throw new Error('provider-finish-length')

      return await objectPromise
    }
  }
}
