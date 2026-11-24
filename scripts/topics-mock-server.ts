import { createServer } from 'node:http'
import type { ServerResponse } from 'node:http'
import type { TopicGenerationOutput } from '../packages/shared/src/topics.ts'

/**
 * Mock OpenAI-compatible endpoint for the topics Electron smoke. It streams
 * structured candidates and exposes `/control`, `/state`, and `/last` so the
 * driver can switch between normal, short, empty, failure, rejection, and slow
 * runs and inspect exactly what main sent.
 */
const port = Number(process.env.PORT ?? process.argv[2] ?? 11437)

let mode = 'normal'
let requests = 0
let aborted = 0

interface LastRequest {
  system: string
  prompt: string
  stream: boolean
  responseFormat: unknown
}

let last: LastRequest | null = null

type TopicDraft = TopicGenerationOutput['candidates'][number]

function candidates(count: number, batchNumber: number, l1Japanese: boolean): TopicDraft[] {
  return Array.from({ length: count }, (_, index) => ({
    title: `Batch ${batchNumber} topic ${index + 1}: Morning at the market`,
    prompt: `Batch ${batchNumber} prompt ${index + 1}: Describe a morning at a busy market, what you bought, and who you met.`,
    whyL1: l1Japanese
      ? `第 ${batchNumber} 批第 ${index + 1} 題：日本語の説明です。`
      : `第 ${batchNumber} 批第 ${index + 1} 题：按你的水平和最近的错题重点来写。`,
    starter: {
      text: `Batch ${batchNumber} model sentence ${index + 1}.`,
      glossL1: l1Japanese
        ? `第 ${batchNumber} 批第 ${index + 1} 句の説明です。`
        : `第 ${batchNumber} 批第 ${index + 1} 句的释义。`
    }
  }))
}

function payloadFor(system: string): TopicGenerationOutput {
  const l1Japanese = /first language is Japanese/u.test(system)
  if (mode === 'empty') return { candidates: [] }
  if (mode === 'short') return { candidates: candidates(2, requests, l1Japanese) }
  if (mode === 'one') return { candidates: candidates(1, requests, l1Japanese) }
  return { candidates: candidates(3, requests, l1Japanese) }
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body)
  })
  res.end(body)
}

interface ChatMessage {
  role?: string
  content?: unknown
}

interface ChatRequestBody {
  messages?: ChatMessage[]
  stream?: unknown
  response_format?: unknown
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)

  if (url.pathname === '/v1/models' && req.method === 'GET') {
    sendJson(res, 200, {
      object: 'list',
      data: [{ id: 'test-model', object: 'model', created: 0, owned_by: 'mock' }]
    })
    return
  }

  if (url.pathname === '/control' && req.method === 'POST') {
    let body = ''
    req.on('data', (chunk: Buffer) => (body += chunk.toString()))
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}') as { mode?: string | number | boolean | null }
      mode = String(parsed.mode ?? 'normal')
      sendJson(res, 200, { mode })
    })
    return
  }

  if (url.pathname === '/state' && req.method === 'GET') {
    sendJson(res, 200, { mode, requests, aborted })
    return
  }

  if (url.pathname === '/last' && req.method === 'GET') {
    sendJson(res, 200, last ?? {})
    return
  }

  if (url.pathname === '/reset' && req.method === 'POST') {
    requests = 0
    aborted = 0
    last = null
    mode = 'normal'
    sendJson(res, 200, { ok: true })
    return
  }

  if (url.pathname === '/v1/chat/completions' && req.method === 'POST') {
    let body = ''
    req.on('data', (chunk: Buffer) => (body += chunk.toString()))
    req.on('end', () => {
      let parsed: ChatRequestBody = {}
      try {
        parsed = JSON.parse(body) as ChatRequestBody
      } catch {
        sendJson(res, 400, { error: { message: 'bad json' } })
        return
      }

      requests += 1
      const system = parsed.messages?.find((message) => message.role === 'system')?.content ?? ''
      const prompt = parsed.messages?.find((message) => message.role === 'user')?.content ?? ''
      last = {
        system: typeof system === 'string' ? system : '',
        prompt: typeof prompt === 'string' ? prompt : '',
        stream: parsed.stream === true,
        responseFormat: parsed.response_format ?? null
      }

      if (mode === 'fail') {
        sendJson(res, 500, { error: { message: 'mock provider exploded with sk-secret' } })
        return
      }

      // A policy rejection: the endpoint refuses the request itself (HTTP 400),
      // so the app must name the endpoint rather than the model's answer.
      if (mode === 'reject') {
        sendJson(res, 400, { error: { message: 'missing required request header' } })
        return
      }

      const json = JSON.stringify(payloadFor(last.system))

      if (mode === 'slow') {
        const timer = setTimeout(() => {
          sendJson(res, 200, { error: { message: 'slow response never used' } })
        }, 60_000)
        res.on('close', () => {
          clearTimeout(timer)
          if (!res.writableEnded) aborted += 1
        })
        return
      }

      const respond = () => {
        if (parsed.stream !== true) {
          sendJson(res, 200, {
            id: 'chatcmpl-mock',
            object: 'chat.completion',
            created: 0,
            model: 'test-model',
            choices: [
              { index: 0, message: { role: 'assistant', content: json }, finish_reason: 'stop' }
            ]
          })
          return
        }

        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive'
        })
        const send = (payload: unknown) => {
          res.write(`data: ${JSON.stringify(payload)}\n\n`)
        }
        send({
          id: 'chatcmpl-mock',
          object: 'chat.completion.chunk',
          created: 0,
          model: 'test-model',
          choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }]
        })
        const size = Math.max(1, Math.ceil(json.length / 5))
        for (let index = 0; index < json.length; index += size) {
          send({
            id: 'chatcmpl-mock',
            object: 'chat.completion.chunk',
            created: 0,
            model: 'test-model',
            choices: [
              {
                index: 0,
                delta: { content: json.slice(index, index + size) },
                finish_reason: null
              }
            ]
          })
        }
        send({
          id: 'chatcmpl-mock',
          object: 'chat.completion.chunk',
          created: 0,
          model: 'test-model',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
        })
        res.write('data: [DONE]\n\n')
        res.end()
      }

      // Long enough for the driver to observe the status-only running state.
      setTimeout(respond, 900)
    })
    return
  }

  sendJson(res, 404, { error: { message: 'not found' } })
})

server.listen(port, '127.0.0.1', () => {
  console.log(`topics mock listening on http://127.0.0.1:${port}/v1`)
})
