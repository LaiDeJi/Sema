import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'

/**
 * A tiny OpenAI-compatible mock for the drill Electron smoke.
 *
 * It streams structured JSON through the chat-completions SSE shape, writes one
 * L1 instruction per requested id, and turns answer markers into verdicts so the
 * smoke can drive 改对了 / 还差一点 / 意思变了 / a failed judging call.
 *
 * Usage: node scripts/mock-llm.ts [port]
 *   MOCK_FAIL_FIRST_GENERATION=0 keeps the first generation green.
 */

const port = Number(process.argv[2] ?? 9477)
const failFirstGeneration = process.env['MOCK_FAIL_FIRST_GENERATION'] !== '0'
let generationCalls = 0
let judgeCalls = 0

interface RequestRecord {
  at: string
  kind: 'judge' | 'generate'
  stream: boolean
  call?: number
}

const requests: RequestRecord[] = []

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

interface GenerationItem {
  id: string
  category: string
}

function parseGenerationItems(prompt: string): GenerationItem[] {
  const items: GenerationItem[] = []
  const pattern = /id: (\S+)\n\s+category: ([^\n]+)/gu
  let match: RegExpExecArray | null
  while ((match = pattern.exec(prompt)) !== null) {
    items.push({ id: match[1]!, category: match[2]!.trim() })
  }
  return items
}

function generationOutput(prompt: string): string {
  const items = parseGenerationItems(prompt)
  return JSON.stringify({
    exercises: items.map((item) => ({
      sourceEventId: item.id,
      // Deliberately generic: never the stored fix, never the corrected word.
      instructionL1: `这一处的${item.category}需要检查；只改加下划线那一处，其他先不动。`
    }))
  })
}

type JudgeOutput =
  { fail: string } | { verdict: 'solved' | 'partial' | 'offTarget'; noteL1: string }

function judgeOutput(prompt: string): JudgeOutput {
  const answerMatch = prompt.match(/The learner's answer[^\n]*\n"""\n([\s\S]*?)\n"""/u)
  const answer = answerMatch ? answerMatch[1]! : prompt
  if (answer.includes('FAILJUDGE')) {
    return { fail: 'mock judge failure' }
  }
  if (answer.includes('OFFTARGET')) {
    return {
      verdict: 'offTarget',
      noteL1: '意思变了；改写时先保住原句的意思。'
    }
  }
  if (answer.includes('PARTIAL')) {
    return {
      verdict: 'partial',
      noteL1: '意思还在，划线的地方还差一点。'
    }
  }
  return { verdict: 'solved', noteL1: '改对了，意思没有变。' }
}

function sse(res: ServerResponse, content: string): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })
  const chunks: string[] = []
  for (let index = 0; index < content.length; index += 16) {
    chunks.push(content.slice(index, index + 16))
  }
  let index = 0
  // A quiet first beat so the run frame's status line is observable in the smoke.
  setTimeout(() => {
    const timer = setInterval(() => {
      if (index >= chunks.length) {
        clearInterval(timer)
        const done = {
          id: 'chatcmpl-mock',
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: 'mock-model',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
        }
        res.write(`data: ${JSON.stringify(done)}\n\n`)
        res.write('data: [DONE]\n\n')
        res.end()
        return
      }
      const chunk = {
        id: 'chatcmpl-mock',
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model: 'mock-model',
        choices: [
          {
            index: 0,
            delta: { role: 'assistant', content: chunks[index]! },
            finish_reason: null
          }
        ]
      }
      res.write(`data: ${JSON.stringify(chunk)}\n\n`)
      index += 1
    }, 12)
  }, 350)
}

interface ChatMessage {
  role?: string
  content?: string
}

interface ChatRequestBody {
  messages?: ChatMessage[]
  stream?: boolean
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)

  if (request.method === 'GET' && url.pathname === '/__stats') {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ generationCalls, judgeCalls, requests }))
    return
  }

  if (request.method === 'GET' && url.pathname.endsWith('/models')) {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ data: [{ id: 'mock-model', object: 'model' }] }))
    return
  }

  if (request.method !== 'POST' || !url.pathname.endsWith('/chat/completions')) {
    response.writeHead(404, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ error: { message: 'not found' } }))
    return
  }

  const raw = await readBody(request)
  let body: ChatRequestBody
  try {
    body = JSON.parse(raw) as ChatRequestBody
  } catch {
    body = {}
  }
  const messages = Array.isArray(body.messages) ? body.messages : []
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n')
  const prompt = messages
    .filter((message) => message.role === 'user')
    .map((message) => message.content)
    .join('\n')
  const judging = /judge one rewrite exercise/iu.test(system)
  const requestRecord: RequestRecord = {
    at: new Date().toISOString(),
    kind: judging ? 'judge' : 'generate',
    stream: body.stream !== false
  }
  requests.push(requestRecord)

  if (!judging) {
    generationCalls += 1
    requestRecord.call = generationCalls
    if (failFirstGeneration && generationCalls === 1) {
      response.writeHead(500, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({ error: { message: 'mock generation failure', type: 'server_error' } })
      )
      return
    }
    const content = generationOutput(prompt)
    if (body.stream === false) {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          id: 'chatcmpl-mock',
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }]
        })
      )
      return
    }
    sse(response, content)
    return
  }

  judgeCalls += 1
  requestRecord.call = judgeCalls
  const output = judgeOutput(prompt)
  if ('fail' in output) {
    response.writeHead(500, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ error: { message: output.fail, type: 'server_error' } }))
    return
  }
  const content = JSON.stringify(output)
  if (body.stream === false) {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(
      JSON.stringify({
        id: 'chatcmpl-mock',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }]
      })
    )
    return
  }
  sse(response, content)
}

const server = createServer((request, response) => {
  void handle(request, response)
})

server.listen(port, '127.0.0.1', () => {
  console.log(`mock-llm listening on http://127.0.0.1:${port}`)
})
