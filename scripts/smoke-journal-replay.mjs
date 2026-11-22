import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Restart replay for the false-positive ledger. Run after the main smoke with
 * the same isolated userData: the exclusions live only in `events.jsonl`, so a
 * fresh app process must show the same excluded section and counts.
 */
const endpoint = process.env.CDP ?? 'http://127.0.0.1:9333'
const outDir =
  process.env.SEMA_SMOKE_SHOTS ?? process.env.SHOT_DIR ?? join(tmpdir(), 'sema-smoke', 't25-shots')
await mkdir(outDir, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const failures = []
function check(condition, label, detail = '') {
  if (condition) console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`)
  else {
    failures.push(label)
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function listTarget() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${endpoint}/json/list`)
      const targets = await response.json()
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
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})

let nextId = 1
const pending = new Map()
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) reject(new Error(message.error.message))
    else resolve(message.result)
  }
})

function send(method, params = {}) {
  nextId += 1
  const id = nextId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  })
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
  }
  return result.result?.value
}

async function waitFor(expression, label, timeout = 15_000) {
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

await send('Runtime.enable')
await send('Page.enable')
await waitFor(`Boolean(document.querySelector('aside nav'))`, 'app shell boots')
await evaluate(`document.querySelectorAll('aside nav button')[1].click()`)
await waitFor(
  `document.querySelector('main header')?.innerText.includes('错题本')`,
  'journal page opens after restart'
)

const state = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('main ul > li')].map((row) => ({
    text: row.innerText || '',
    badge: (row.innerText || '').includes('已排除'),
    undo: [...row.querySelectorAll('button')].some(
      (button) => (button.innerText || '').trim() === '撤销排除'
    )
  }));
  return {
    header: document.querySelector('main header p')?.innerText ?? '',
    rail: document.querySelectorAll('aside nav button')[1]?.getAttribute('aria-label') ?? '',
    band: document.querySelector('section[aria-label="错题统计"]')?.innerText ?? '',
    excludedHeading: document.querySelector('#journal-excluded-heading')?.parentElement?.innerText ?? '',
    excludedRows: [...document.querySelectorAll('#journal-excluded-heading ~ ul > li')].map((row) => ({
      text: row.innerText || '',
      badge: (row.innerText || '').includes('已排除'),
      undo: [...row.querySelectorAll('button')].some(
        (button) => (button.innerText || '').trim() === '撤销排除'
      )
    })),
    rows
  };
})()`)

check(state.header === '11 条记录 · 4 条已排除', 'replay restores the header counts', state.header)
check(state.rail === '错题本，11 条', 'replay restores the rail badge', state.rail)
check(state.band.includes('已排除 4 条'), 'replay restores the band excluded count', state.band)
check(
  state.excludedRows.length === 4,
  'replay restores four excluded rows',
  String(state.excludedRows.length)
)
const buyed = state.excludedRows.find((row) => row.text.includes('buyed'))
const quick = state.excludedRows.find((row) => row.text.includes('quick'))
const question = state.excludedRows.find((row) => row.text.includes('question'))
const hot = state.excludedRows.find((row) => row.text.includes('hot'))
check(Boolean(buyed), 'replay keeps the disagreed row')
check(buyed?.text.includes('模型坚持：有错'), 'replay restores the disagreed copy', buyed?.text)
check(buyed?.text.includes('这里用过去式也对。'), 'replay restores the L1 reason', buyed?.text)
check(Boolean(quick), 'replay keeps the unavailable row')
check(quick?.text.includes('这次没能复核'), 'replay restores the unavailable outcome', quick?.text)
check(Boolean(question), 'replay keeps the agreed row')
check(
  question?.text.includes('模型认同：不是错误'),
  'replay restores the agreed outcome',
  question?.text
)
check(Boolean(hot), 'replay keeps the seeded agreed row')
check(
  hot?.text.includes('模型认同：不是错误'),
  'replay restores the seeded recorded outcome',
  hot?.text
)
check(
  state.excludedRows.every((row) => row.badge && row.undo),
  'every replayed excluded row keeps its badge and undo'
)
check(
  !state.rows.some((row) => row.text.includes('buyed') && !row.badge),
  'the disagreed row is not duplicated in the active ledger'
)

const shot = await send('Page.captureScreenshot', { format: 'png' })
await writeFile(join(outDir, 'journal-replay.png'), Buffer.from(shot.data, 'base64'))

console.log(`\nReplay screenshot: ${outDir}`)
if (failures.length > 0) {
  console.log(`\n${failures.length} failure(s): ${failures.join(' | ')}`)
  process.exitCode = 1
} else {
  console.log('\nAll replay checks passed.')
}
ws.close()
