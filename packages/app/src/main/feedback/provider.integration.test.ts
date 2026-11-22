import { createServer } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import type { ProviderSnapshot } from '../llm/provider'
import { createFeedbackProvider } from './provider'

const servers: Array<ReturnType<typeof createServer>> = []

function streamServer(pieces: string[]): Promise<{ baseUrl: string }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (data) => (body += data))
      req.on('end', () => {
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
            choices: [{ index: 0, delta: { content: piece }, finish_reason: null }]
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
})
