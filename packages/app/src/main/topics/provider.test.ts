import { createServer } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTopicsProvider, type TopicsProviderSnapshot } from './provider'

const servers: Array<ReturnType<typeof createServer>> = []

function streamServer(
  pieces: string[]
): Promise<{ baseUrl: string; bodies: Record<string, unknown>[] }> {
  return new Promise((resolve) => {
    const bodies: Record<string, unknown>[] = []
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (data) => (body += data))
      req.on('end', () => {
        bodies.push(JSON.parse(body) as Record<string, unknown>)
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
      resolve({ baseUrl: `http://127.0.0.1:${address.port}/v1`, bodies })
    })
  })
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

const output = {
  candidates: [
    {
      title: 'A morning at the market',
      prompt: 'Describe a morning at a busy market.',
      whyL1: '日常叙事，练过去时。',
      starter: {
        text: 'I had just arrived when the rain started.',
        glossL1: '我刚到，雨就下起来了。'
      }
    }
  ]
}

describe('topics provider over a real HTTP endpoint', () => {
  it('streams structured candidates and reports incoming bytes', async () => {
    const { baseUrl, bodies } = await streamServer([JSON.stringify(output)])
    const snapshot: TopicsProviderSnapshot = {
      name: 'Mock',
      baseUrl,
      resolvedBaseUrl: null,
      modelId: 'mock-model',
      apiKey: null
    }
    const provider = createTopicsProvider(snapshot)
    let bytes = 0
    const onFinishReason = vi.fn()
    const controller = new AbortController()
    const result = await provider.generate({
      system: 'system',
      prompt: 'prompt',
      signal: controller.signal,
      onBytes: () => {
        bytes += 1
      },
      onFinishReason
    })
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]?.starter?.glossL1).toContain('雨')
    expect(bytes).toBeGreaterThan(0)
    expect(onFinishReason).toHaveBeenCalledWith('stop')

    // The real adapter serializes the response_format: the string caps must
    // not reach the endpoint (ADR 0006), while the shape still does.
    const responseFormat = bodies[0]?.['response_format'] as
      { json_schema?: { schema?: Record<string, unknown> } } | undefined
    const wire = responseFormat?.json_schema?.schema
    expect(wire).toBeDefined()
    expect(JSON.stringify(wire)).not.toContain('maxLength')
    expect(wire).toMatchObject({ type: 'object', additionalProperties: false })
  })
})
