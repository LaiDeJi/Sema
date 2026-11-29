import { describe, expect, it, vi } from 'vitest'
import {
  clearProviderCache,
  providerFor,
  providerSettingsFor,
  type ProviderSnapshot,
  type StreamObjectLike,
  type StreamObjectOptionsLike,
  type StreamObjectPartLike,
  type StreamObjectResultLike
} from '../llm/provider'
import { createFeedbackProvider } from './provider'

const snapshot: ProviderSnapshot = {
  name: 'Sema',
  baseUrl: 'https://api.example.com',
  resolvedBaseUrl: 'https://api.example.com/v1',
  modelId: 'deepseek-chat',
  apiKey: 'sk-test-123',
  headers: { 'X-Tenant': 'sema' },
  requestBody: { top_k: 20, model: 'evil-model', messages: [] },
  providerOptions: { reasoningEffort: 'low' },
  quirks: 'default'
}

describe('provider settings', () => {
  it('uses resolvedBaseUrl when the probe recorded one', () => {
    expect(providerSettingsFor(snapshot).baseURL).toBe('https://api.example.com/v1')
    expect(providerSettingsFor({ ...snapshot, resolvedBaseUrl: null }).baseURL).toBe(
      'https://api.example.com'
    )
  })

  it('passes the key only when one was read at run start', () => {
    expect(providerSettingsFor(snapshot).apiKey).toBe('sk-test-123')
    expect(providerSettingsFor({ ...snapshot, apiKey: null }).apiKey).toBeUndefined()
  })

  it('forwards headers and sends provider options under the provider key', () => {
    const settings = providerSettingsFor(snapshot)
    expect(settings.headers).toEqual({ 'X-Tenant': 'sema' })
    expect(settings.providerOptions).toEqual({ sema: { reasoningEffort: 'low' } })
  })

  it('merges request body extras but never lets them take a reserved key', () => {
    const body = providerSettingsFor(snapshot).transformRequestBody({ messages: ['safe'] })
    expect(body.top_k).toBe(20)
    expect(body.messages).toEqual(['safe'])
    expect(body.model).toBeUndefined()
  })

  it('json-object drops structured output but keeps the extras', () => {
    const settings = providerSettingsFor({ ...snapshot, quirks: 'json-object' })
    expect(settings.supportsStructuredOutputs).toBe(false)
    expect(settings.transformRequestBody({ messages: [] }).top_k).toBe(20)
  })

  it('json-object replaces response_format last, after extras and adapter args', () => {
    const settings = providerSettingsFor({
      ...snapshot,
      quirks: 'json-object',
      requestBody: { temperature: 0.2, response_format: { type: 'json_schema' } }
    })
    const body = settings.transformRequestBody({
      messages: [],
      response_format: { type: 'json_schema', json_schema: { name: 'x' } }
    })
    expect(body.response_format).toEqual({ type: 'json_object' })
    expect(body.temperature).toBe(0.2)
  })

  it('default keeps the structured response_format the adapter asks for', () => {
    const settings = providerSettingsFor({ ...snapshot, quirks: 'default' })
    expect(settings.supportsStructuredOutputs).toBe(true)
    expect(settings.transformRequestBody({ response_format: { type: 'json_schema' } })).toEqual({
      response_format: { type: 'json_schema' },
      top_k: 20
    })
  })

  it('no-response-format applies last, removing a response_format from extras', () => {
    const settings = providerSettingsFor({
      ...snapshot,
      quirks: 'no-response-format',
      requestBody: { temperature: 0.2, response_format: { type: 'json_object' } }
    })
    const body = settings.transformRequestBody({ response_format: { type: 'json_schema' } })
    expect(body.response_format).toBeUndefined()
    expect(body.temperature).toBe(0.2)
  })

  it('meets an OpenCode Go preset header requirement out of the box', () => {
    const settings = providerSettingsFor({
      ...snapshot,
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      resolvedBaseUrl: null,
      headers: { 'X-Tenant': 'sema' },
      runSessionId: 'run-123'
    })
    expect(settings.headers).toEqual({
      'X-Tenant': 'sema',
      'x-opencode-session': 'run-123'
    })
  })

  it('keeps a user-set session header instead of the per-run one', () => {
    const settings = providerSettingsFor({
      ...snapshot,
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      resolvedBaseUrl: null,
      headers: { 'X-OpenCode-Session': 'mine' },
      runSessionId: 'run-123'
    })
    expect(settings.headers).toEqual({ 'X-OpenCode-Session': 'mine' })
  })

  it('adds no preset headers outside OpenCode Go', () => {
    const settings = providerSettingsFor({ ...snapshot, runSessionId: 'run-123' })
    expect(settings.headers).toEqual({ 'X-Tenant': 'sema' })
  })
})

function iterate<T>(items: readonly T[]): AsyncIterable<T> {
  return {
    [Symbol.asyncIterator]: () => {
      let index = 0
      return {
        next: () =>
          Promise.resolve(
            index < items.length
              ? { value: items[index++]!, done: false as const }
              : { value: undefined, done: true as const }
          )
      }
    }
  }
}

function fakeStream(parts: StreamObjectPartLike[], final: unknown): StreamObjectResultLike {
  return {
    fullStream: iterate(parts),
    object: Promise.resolve(final)
  }
}

describe('provider lifecycle', () => {
  it('reuses one adapter for an identical configuration and key', () => {
    clearProviderCache()
    const first = providerFor(snapshot)
    expect(providerFor({ ...snapshot })).toBe(first)
    clearProviderCache()
  })

  it('creates a new adapter when the key or advanced data changes', () => {
    clearProviderCache()
    const base = providerFor(snapshot)
    expect(providerFor({ ...snapshot, apiKey: 'sk-rotated' })).not.toBe(base)
    expect(providerFor({ ...snapshot, headers: { 'X-Tenant': 'other' } })).not.toBe(base)
    expect(providerFor({ ...snapshot, requestBody: { top_k: 5 } })).not.toBe(base)
    expect(providerFor({ ...snapshot, providerOptions: { reasoningEffort: 'high' } })).not.toBe(
      base
    )
    expect(providerFor({ ...snapshot, quirks: 'json-object' })).not.toBe(base)
    clearProviderCache()
  })

  it('evicts the least recently used adapter once the cache is full', () => {
    clearProviderCache()
    const first = providerFor(snapshot)
    for (let index = 0; index < 8; index += 1) {
      providerFor({ ...snapshot, resolvedBaseUrl: `https://api${index}.example.com` })
    }
    // The first entry was pushed out; asking again builds a new instance.
    expect(providerFor(snapshot)).not.toBe(first)
    clearProviderCache()
  })
})

describe('feedback provider', () => {
  const output = {
    issues: [],
    summaryL1: '没有发现问题。',
    estimatedLevel: 'B1'
  }

  it('streams only byte and partial-issue signals, then returns the object', async () => {
    const calls: StreamObjectOptionsLike[] = []
    const streamObject: StreamObjectLike = (options) => {
      calls.push(options)
      return fakeStream(
        [
          { type: 'text-delta', textDelta: '{"issues":' },
          { type: 'object', object: { issues: [{ quote: 'a' }] } },
          { type: 'finish' }
        ],
        output
      )
    }
    const provider = createFeedbackProvider(snapshot, { streamObject })
    const onBytes = vi.fn()
    const onPartial = vi.fn()

    const result = await provider.stream({
      system: 'system',
      prompt: 'prompt',
      signal: new AbortController().signal,
      onBytes,
      onPartial
    })

    expect(result).toEqual(output)
    // Both the raw text and the parsed partial prove the endpoint is alive.
    expect(onBytes).toHaveBeenCalledTimes(2)
    expect(onPartial).toHaveBeenCalledWith({ issues: [{ quote: 'a' }] })
    expect(calls[0]?.system).toBe('system')
    expect(calls[0]?.prompt).toBe('prompt')
    expect(calls[0]?.maxRetries).toBe(0)
    expect(calls[0]?.providerOptions).toEqual({ sema: { reasoningEffort: 'low' } })
    expect(calls[0]?.model).toBeDefined()
  })

  it('accepts quote and occurrence without model-computed offsets', async () => {
    const quoted = {
      issues: [
        {
          quote: 'go',
          occurrence: 1,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '上周末的事用过去时。'
        }
      ],
      summaryL1: '整体清楚。',
      estimatedLevel: 'B1'
    }
    const provider = createFeedbackProvider(snapshot, {
      streamObject: () =>
        fakeStream(
          [
            { type: 'text-delta', textDelta: JSON.stringify(quoted) },
            { type: 'object', object: quoted },
            { type: 'finish' }
          ],
          quoted
        )
    })

    await expect(
      provider.stream({
        system: 's',
        prompt: 'p',
        signal: new AbortController().signal,
        onBytes: () => {},
        onPartial: () => {}
      })
    ).resolves.toEqual(quoted)
  })

  it('rethrows a stream error part so the engine can map it', async () => {
    const failure = new Error('upstream exploded')
    const provider = createFeedbackProvider(snapshot, {
      streamObject: () => fakeStream([{ type: 'error', error: failure }], output)
    })

    await expect(
      provider.stream({
        system: 's',
        prompt: 'p',
        signal: new AbortController().signal,
        onBytes: () => {},
        onPartial: () => {}
      })
    ).rejects.toBe(failure)
  })

  it('rethrows a rejected final object (schema or truncation)', async () => {
    const failure = new Error('invalid response')
    const provider = createFeedbackProvider(snapshot, {
      streamObject: () =>
        ({
          fullStream: iterate([{ type: 'finish' }]),
          object: Promise.reject(failure)
        }) satisfies StreamObjectResultLike
    })

    await expect(
      provider.stream({
        system: 's',
        prompt: 'p',
        signal: new AbortController().signal,
        onBytes: () => {},
        onPartial: () => {}
      })
    ).rejects.toBe(failure)
  })

  it('rejects finishReason length even when the JSON object parsed', async () => {
    const provider = createFeedbackProvider(snapshot, {
      streamObject: () =>
        fakeStream(
          [
            { type: 'object', object: output },
            { type: 'finish', finishReason: 'length' }
          ],
          output
        )
    })

    await expect(
      provider.stream({
        system: 's',
        prompt: 'p',
        signal: new AbortController().signal,
        onBytes: () => {},
        onPartial: () => {}
      })
    ).rejects.toThrow('provider-finish-length')
  })

  it('reports the terminal finishReason to the run for safe logging', async () => {
    const provider = createFeedbackProvider(snapshot, {
      streamObject: () =>
        fakeStream(
          [
            { type: 'object', object: output },
            { type: 'finish', finishReason: 'stop' }
          ],
          output
        )
    })
    const onFinishReason = vi.fn()

    await provider.stream({
      system: 's',
      prompt: 'p',
      signal: new AbortController().signal,
      onBytes: () => {},
      onPartial: () => {},
      onFinishReason
    })
    expect(onFinishReason).toHaveBeenCalledWith('stop')
  })

  it('honours the abort signal passed to streamObject', async () => {
    const controller = new AbortController()
    let seen: AbortSignal | undefined
    const provider = createFeedbackProvider(snapshot, {
      streamObject: (options) => {
        seen = options.abortSignal
        return fakeStream([{ type: 'finish' }], output)
      }
    })

    await provider.stream({
      system: 's',
      prompt: 'p',
      signal: controller.signal,
      onBytes: () => {},
      onPartial: () => {}
    })
    expect(seen).toBe(controller.signal)
  })
})
