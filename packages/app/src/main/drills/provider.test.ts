import { describe, expect, it } from 'vitest'
import type { StreamObjectLike } from '../llm/provider'
import { createDrillProvider } from './provider'

type DrillStreamOptionsLike = Parameters<StreamObjectLike>[0]

function fakeStream(parts: unknown[], object: unknown) {
  const calls: DrillStreamOptionsLike[] = []
  return {
    calls,
    streamObject: (options: DrillStreamOptionsLike) => {
      calls.push(options)
      return {
        fullStream: (async function* () {
          await Promise.resolve()
          for (const part of parts) yield part as { type: string }
        })(),
        object: Promise.resolve(object)
      }
    }
  }
}

const snapshot = {
  name: 'DeepSeek',
  baseUrl: 'https://api.example.com/v1',
  resolvedBaseUrl: null,
  modelId: 'deepseek-chat',
  apiKey: 'sk-test'
}

describe('drill provider', () => {
  it('streams the generation schema, reports bytes and partial counts, and never retries', async () => {
    const fake = fakeStream(
      [
        { type: 'text-delta' },
        {
          type: 'object',
          object: { exercises: [{ sourceEventId: 'e1', instructionL1: '只改时态。' }] }
        }
      ],
      { exercises: [{ sourceEventId: 'e1', instructionL1: '只改时态。' }] }
    )
    const provider = createDrillProvider(snapshot, { streamObject: fake.streamObject })
    const partials: unknown[] = []
    let bytes = 0
    const output = await provider.generate({
      system: 'system',
      prompt: 'prompt',
      signal: new AbortController().signal,
      onBytes: () => (bytes += 1),
      onPartial: (partial) => partials.push(partial)
    })
    expect(output.exercises[0]?.sourceEventId).toBe('e1')
    // The text delta and the parsed partial both prove the endpoint is alive.
    expect(bytes).toBe(2)
    expect(partials).toHaveLength(1)
    expect(fake.calls[0]?.maxRetries).toBe(0)
    expect(fake.calls[0]?.abortSignal).toBeInstanceOf(AbortSignal)
  })

  it('uses the judge schema for one verdict and its L1 note', async () => {
    const fake = fakeStream([], { verdict: 'partial', noteL1: '还差一点。' })
    const provider = createDrillProvider(snapshot, { streamObject: fake.streamObject })
    const output = await provider.judge({
      system: 'system',
      prompt: 'prompt',
      signal: new AbortController().signal,
      onBytes: () => {},
      onPartial: () => {}
    })
    expect(output).toEqual({ verdict: 'partial', noteL1: '还差一点。' })
  })

  it('rejects a malformed terminal object as invalid output', async () => {
    const fake = fakeStream([], { verdict: 'skipped', noteL1: '不。' })
    const provider = createDrillProvider(snapshot, { streamObject: fake.streamObject })
    await expect(
      provider.judge({
        system: 'system',
        prompt: 'prompt',
        signal: new AbortController().signal,
        onBytes: () => {},
        onPartial: () => {}
      })
    ).rejects.toThrow()
  })
})
