import { createServer } from 'node:http'

/**
 * The Electron smoke's OpenAI-compatible endpoint. It answers the real AI SDK
 * requests and lets the driver choose the next second-opinion outcome:
 *
 *     GET /__mode?value=agreed|disagreed|error|slow
 *
 * One server for the whole run; no key is required.
 */
const port = Number(process.env.MOCK_PORT ?? '11435')
let mode = 'agreed'

function json(response, status, body) {
  const text = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text)
  })
  response.end(text)
}

function chunk(delta, finishReason = null) {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-smoke',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'test-model',
    choices: [{ index: 0, delta, finish_reason: finishReason }]
  })}\n\n`
}

function contentForMode() {
  if (mode === 'disagreed') {
    return JSON.stringify({ agrees: false, reasonL1: '这里用过去式也对。' })
  }
  return JSON.stringify({ agrees: true })
}

function readBody(request) {
  return new Promise((resolve) => {
    const chunks = []
    request.on('data', (part) => chunks.push(part))
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      try {
        resolve(text ? JSON.parse(text) : {})
      } catch {
        resolve({})
      }
    })
    request.on('error', () => resolve({}))
  })
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`)

  if (url.pathname === '/__mode') {
    if (request.method === 'POST' || url.searchParams.has('value')) {
      const next = url.searchParams.get('value') ?? ''
      if (['agreed', 'disagreed', 'error', 'slow'].includes(next)) mode = next
    }
    return json(response, 200, { mode })
  }

  if (url.pathname.endsWith('/models')) {
    return json(response, 200, {
      object: 'list',
      data: [{ id: 'test-model', object: 'model', created: 1, owned_by: 'smoke' }]
    })
  }

  if (!url.pathname.endsWith('/chat/completions')) {
    return json(response, 404, { error: { message: 'not found' } })
  }

  const body = await readBody(request)
  if (mode === 'error') {
    return json(response, 500, { error: { message: 'smoke endpoint failed' } })
  }

  // Cancel needs a request that is still open when the click happens.
  if (mode === 'slow') {
    await new Promise((resolve) => setTimeout(resolve, 3000))
  }
  if (response.writableEnded || response.destroyed) return

  const content = contentForMode()
  if (body.stream === false) {
    return json(response, 200, {
      id: 'chatcmpl-smoke',
      object: 'chat.completion',
      created: 1,
      model: 'test-model',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }]
    })
  }

  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive'
  })
  response.write(chunk({ role: 'assistant', content: '' }))
  response.write(chunk({ content }))
  response.write(chunk({}, 'stop'))
  response.write('data: [DONE]\n\n')
  response.end()
})

server.listen(port, '127.0.0.1', () => {
  console.log(`mock llm listening on http://127.0.0.1:${port}`)
})
