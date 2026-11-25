import { createServer } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { clearProviderCache, type ProviderSnapshot } from '../llm/provider'
import { createFeedbackProvider } from './provider'

const servers: Array<ReturnType<typeof createServer>> = []

/** Every request's client headers, in arrival order. */
type CapturedRequests = Array<Record<string, string | string[] | undefined>>

type StreamPiece = string | { content?: string; reasoning_content?: string }

function streamServer(
  pieces: StreamPiece[],
  captured: CapturedRequests = []
): Promise<{ baseUrl: string }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (data) => (body += data))
      req.on('end', () => {
        captured.push(req.headers)
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive'
        })
        const send = (payload: unknown): void => {
          res.write(`data: ${JSON.stringify(payload)}\n\n`)
        }
        send({
          id: 'chatcmpl-test',
          object: 'chat.completion.chunk',
          created: 0,
          model: 'mock-model',
          choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }]
        })
        for (const piece of pieces) {
          send({
            id: 'chatcmpl-test',
            object: 'chat.completion.chunk',
            created: 0,
            model: 'mock-model',
            choices: [
              {
                index: 0,
                delta: typeof piece === 'string' ? { content: piece } : piece,
                finish_reason: null
              }
            ]
          })
        }
        send({
          id: 'chatcmpl-test',
          object: 'chat.completion.chunk',
          created: 0,
          model: 'mock-model',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
        })
        res.write('data: [DONE]\n\n')
        res.end()
      })
    })
    servers.push(server)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('no port')
      resolve({ baseUrl: `http://127.0.0.1:${address.port}/v1` })
    })
  })
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

const output = {
  issues: [
    {
      quote: 'go',
      start: 15,
      end: 17,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事情应该用一般过去时。'
    }
  ],
  summaryL1: '整体清楚。',
  estimatedLevel: 'B1'
}

/** Reroutes one preset's real host to the local mock; returns the restore. */
function rerouteFetch(from: string, to: string): () => void {
  const realFetch = globalThis.fetch
  globalThis.fetch = (input: unknown, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : (input as { url: string }).url
    return realFetch(url.replace(from, to), init)
  }
  return () => {
    globalThis.fetch = realFetch
  }
}

describe('feedback provider over a real HTTP endpoint', () => {
  it('streams structured output from an OpenAI-compatible SSE response', async () => {
    const { baseUrl } = await streamServer([JSON.stringify(output)])
    const snapshot: ProviderSnapshot = {
      name: 'Mock',
      baseUrl,
      resolvedBaseUrl: null,
      modelId: 'mock-model',
      apiKey: null
    }
    const provider = createFeedbackProvider(snapshot)
    const partials: unknown[] = []

    const result = await provider.stream({
      system: 'system',
      prompt: 'prompt',
      signal: new AbortController().signal,
      onBytes: () => {},
      onPartial: (partial) => partials.push(partial)
    })

    expect(result).toEqual(output)
    expect(partials.length).toBeGreaterThan(0)
  })

  it('counts reasoning before the first structured output as activity', async () => {
    const { baseUrl } = await streamServer([
      { reasoning_content: 'think 1 ' },
      { reasoning_content: 'think 2 ' },
      { reasoning_content: 'think 3 ' },
      { reasoning_content: 'think 4 ' },
      JSON.stringify(output)
    ])
    const provider = createFeedbackProvider({
      name: 'Mock',
      baseUrl,
      resolvedBaseUrl: null,
      modelId: 'mock-model',
      apiKey: null
    })
    const events: string[] = []

    await provider.stream({
      system: 'system',
      prompt: 'prompt',
      signal: new AbortController().signal,
      onBytes: () => events.push('bytes'),
      onPartial: () => events.push('partial')
    })

    // streamObject hides reasoning parts; the shared adapter must count them
    // before the SDK can hand over its first parsed object.
    expect(events.slice(0, 4)).toEqual(['bytes', 'bytes', 'bytes', 'bytes'])
    expect(events.indexOf('partial')).toBeGreaterThanOrEqual(4)
  })

  /**
   * The bug this guards: OpenCode Go rejects every inference call with HTTP
   * 400 "MissingSessionID" unless `x-opencode-session` is sent. A connection
   * to the Go preset must work with no manual header at all, and a header the
   * user did set must win. The host is rerouted to the local mock so the
   * preset's real URL stays in the snapshot.
   */
  it('sends the preset session header to OpenCode Go with no connection setup', async () => {
    const captured: CapturedRequests = []
    const { baseUrl } = await streamServer([JSON.stringify(output)], captured)
    const goUrl = 'https://opencode.ai/inference/go/openai/v1'
    const restoreFetch = rerouteFetch(goUrl, baseUrl)

    try {
      const provider = createFeedbackProvider({
        name: 'opencode Go',
        baseUrl: goUrl,
        resolvedBaseUrl: null,
        modelId: 'mock-model',
        apiKey: 'sk-test',
        runSessionId: 'run-session-1'
      })

      await provider.stream({
        system: 'system',
        prompt: 'prompt',
        signal: new AbortController().signal,
        onBytes: () => {}
      })

      expect(captured[0]?.['x-opencode-session']).toBe('run-session-1')
    } finally {
      restoreFetch()
      clearProviderCache()
    }
  })

  it('keeps a user-set session header instead of the run id', async () => {
    const captured: CapturedRequests = []
    const { baseUrl } = await streamServer([JSON.stringify(output)], captured)
    const goUrl = 'https://opencode.ai/inference/go/openai/v1'
    const restoreFetch = rerouteFetch(goUrl, baseUrl)

    try {
      const provider = createFeedbackProvider({
        name: 'opencode Go',
        baseUrl: goUrl,
        resolvedBaseUrl: null,
        modelId: 'mock-model',
        apiKey: 'sk-test',
        runSessionId: 'run-session-1',
        headers: { 'X-OpenCode-Session': 'mine' }
      })

      await provider.stream({
        system: 'system',
        prompt: 'prompt',
        signal: new AbortController().signal,
        onBytes: () => {}
      })

      expect(captured[0]?.['x-opencode-session']).toBe('mine')
    } finally {
      restoreFetch()
      clearProviderCache()
    }
  })
})
