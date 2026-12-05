import { describe, expect, it } from 'vitest'
import type {
  ProviderSnapshot,
  StreamObjectLike,
  StreamObjectOptionsLike,
  StreamObjectPartLike,
  StreamObjectResultLike
} from '../llm/provider'
import { createSecondOpinionProvider } from './provider'

const snapshot: ProviderSnapshot = {
  name: 'Sema',
  baseUrl: 'https://api.example.com',
  resolvedBaseUrl: null,
  modelId: 'deepseek-chat',
  apiKey: 'sk-test-123'
}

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

describe('second-opinion provider', () => {
  it('streams the shared frame and validates the model output', async () => {
    const calls: StreamObjectOptionsLike[] = []
    const streamObject: StreamObjectLike = (options) => {
      calls.push(options)
      return fakeStream([{ type: 'text-delta', textDelta: '{"agrees":' }, { type: 'finish' }], {
        agrees: false,
        reasonL1: '这里用过去时也对。'
      })
    }
    let bytes = 0
    const provider = createSecondOpinionProvider(snapshot, { streamObject })

    const result = await provider.stream({
      system: 'system',
      prompt: 'prompt',
      signal: new AbortController().signal,
      onBytes: () => {
        bytes += 1
      }
    })

    expect(result).toEqual({ agrees: false, reasonL1: '这里用过去时也对。' })
    expect(bytes).toBe(1)
    expect(calls[0]).toMatchObject({
      system: 'system',
      prompt: 'prompt',
      maxRetries: 0
    })
    const wire = calls[0]?.schema as { jsonSchema: Record<string, unknown> }
    expect(wire.jsonSchema).toMatchObject({ type: 'object', additionalProperties: false })
  })

  it('forwards the abort signal and rethrows a provider error part', async () => {
    const controller = new AbortController()
    const failure = new Error('upstream exploded')
    let seen: AbortSignal | undefined
    const provider = createSecondOpinionProvider(snapshot, {
      streamObject: (options) => {
        seen = options.abortSignal
        return fakeStream([{ type: 'error', error: failure }], { agrees: true })
      }
    })

    await expect(
      provider.stream({
        system: 's',
        prompt: 'p',
        signal: controller.signal,
        onBytes: () => {}
      })
    ).rejects.toBe(failure)
    expect(seen).toBe(controller.signal)
  })
})
