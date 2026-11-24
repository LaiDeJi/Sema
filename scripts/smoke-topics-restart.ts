import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TopicBatch } from '../packages/shared/src/topics.ts'

/**
 * Restart replay for the durable topic batch. Run after `smoke-topics` against
 * the same userData with a fresh app process: 选题 must show the saved visible
 * batch, issue no provider request, and offer Regenerate rather than Generate.
 */
const endpoint = process.env.CDP ?? 'http://127.0.0.1:9333'
const mock = process.env.MOCK ?? 'http://127.0.0.1:11437'
const userData = process.env.SEMA_USER_DATA
if (!userData) throw new Error('SEMA_USER_DATA must point at the seeded userData directory')
const outDir =
  process.env.SEMA_SMOKE_SHOTS ?? process.env.SHOT_DIR ?? join(tmpdir(), 'sema-smoke', 't23-shots')
await mkdir(outDir, { recursive: true })

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const failures: string[] = []
function check(condition: boolean | undefined, label: string, detail = ''): void {
  if (condition) console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`)
  else {
    failures.push(label)
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

interface MockState {
  requests: number
}

interface CdpTarget {
  type: string
  webSocketDebuggerUrl: string
}

interface CdpMessage {
  id?: number
  result?: {
    result?: { value?: unknown }
    exceptionDetails?: { exception?: { description?: string }; text?: string }
  }
  error?: { message?: string }
}

const cachePath = join(userData, 'profiles', 'p3', 'topics', 'last-batch.json')
const saved = JSON.parse(await readFile(cachePath, 'utf8')) as {
  schemaVersion: number
  batch: TopicBatch
}
const expected = saved.batch.candidates.map((candidate) => candidate.title)

async function listTarget(): Promise<CdpTarget> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${endpoint}/json/list`)
      const targets = (await response.json()) as CdpTarget[]
      const page = targets.find((target) => target.type === 'page')
      if (page) return page
    } catch {
      // The app is still starting.
    }
    await sleep(250)
  }
  throw new Error('CDP target never appeared')
}

const target = await listTarget()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise<void>((resolve, reject) => {
  ws.addEventListener('open', () => resolve(), { once: true })
  ws.addEventListener('error', reject, { once: true })
})

let nextId = 1
const pending = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (error: Error) => void }
>()
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data as string) as CdpMessage
  if (!message.id || !pending.has(message.id)) return
  const call = pending.get(message.id)!
  pending.delete(message.id)
  if (message.error) call.reject(new Error(message.error.message))
  else call.resolve(message.result)
})

function send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
  nextId += 1
  const id = nextId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression: string): Promise<unknown> {
  const result = (await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  })) as CdpMessage['result']
  if (result?.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ??
        result.exceptionDetails.text ??
        'evaluate failed'
    )
  }
  return result?.result?.value
}

async function waitFor(expression: string, label: string, timeout = 15_000): Promise<boolean> {
  const started = Date.now()
  for (;;) {
    try {
      if (await evaluate(expression)) return true
    } catch {
      // Still booting.
    }
    if (Date.now() - started > timeout) {
      check(false, label, `timed out after ${timeout}ms`)
      return false
    }
    await sleep(150)
  }
}

async function mockRequests(): Promise<number> {
  const response = await fetch(`${mock}/state`)
  return ((await response.json()) as MockState).requests
}

await send('Runtime.enable')
await send('Page.enable')
await waitFor(`Boolean(document.querySelector('aside nav'))`, 'app shell boots')
const before = await mockRequests()
await evaluate(`(() => {
  const button = [...document.querySelectorAll('aside nav button')].find((entry) =>
    (entry.innerText || '').includes('选题')
  );
  button?.click();
})()`)
await waitFor(
  `document.querySelectorAll('main ol > li').length === ${expected.length}`,
  'the saved batch reopens after restart'
)
const titles = (await evaluate(
  `[...document.querySelectorAll('main ol > li')].map((row) => row.innerText)`
)) as string[]
check(
  expected.every((title, index) => titles[index]?.includes(title)),
  'the reopened rows match the saved visible batch in order',
  titles.join(' | ')
)
await sleep(300)
check((await mockRequests()) === before, 'restart issues no provider request')
const text = (await evaluate(`document.querySelector('main')?.innerText ?? ''`)) as string
check(text.includes('重新生成'), 'the whole-batch action reads 重新生成')
check(!text.includes('生成一批题目'), 'a saved batch does not show the empty Generate state')
check(!text.includes('上一批'), 'Previous batch undo is session-only')
const shot = (await send('Page.captureScreenshot', { format: 'png' })) as { data?: string }
if (shot?.data) {
  await writeFile(join(outDir, 'topics-restart.png'), Buffer.from(shot.data, 'base64'))
}

console.log(`\nScreenshots: ${outDir}`)
if (failures.length > 0) {
  console.log(`\n${failures.length} failure(s): ${failures.join(' | ')}`)
  process.exitCode = 1
} else {
  console.log('\nAll topics restart checks passed.')
}
ws.close()
