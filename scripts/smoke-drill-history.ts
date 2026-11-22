import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DrillSession } from '../packages/shared/src/drills.ts'

/**
 * Electron smoke for 练习记录 and the journal's `练过 n 次` (#28).
 *
 * Expects a seeded profile (scripts/smoke-seed.ts), a local mock endpoint
 * (scripts/mock-llm.ts with MOCK_FAIL_FIRST_GENERATION=0), and the app running
 * with CDP. It checks:
 *   - the settled empty state before any round;
 *   - two rounds (one full, one early-ended) in history, newest first;
 *   - every row field, including capped and early-ended length forms;
 *   - the stored round's read-only detail and `返回练习记录`;
 *   - the journal marker collapsed and on an excluded row;
 *   - the range/summary links and their counts.
 *
 * Usage:
 *   SEMA_USER_DATA=<dir> CDP=http://127.0.0.1:9338 \
 *     node scripts/smoke-drill-history.ts
 */

interface CdpTarget {
  type: string
  webSocketDebuggerUrl: string
}

interface CdpExceptionDetails {
  text: string
  exception?: { description?: string }
}

interface CdpResult {
  exceptionDetails?: CdpExceptionDetails
  result?: { value?: unknown }
  data?: string
}

interface CdpMessage {
  id?: number
  error?: { message: string }
  result?: CdpResult
}

interface PendingCall {
  resolve: (value: CdpResult) => void
  reject: (reason: Error) => void
}

interface PracticeMarker {
  eventId: string
  practiceCount: number
}

interface MarkerRow {
  collapsed: boolean
  text: string
}

const userData: string = process.env.SEMA_USER_DATA ?? ''
if (!userData) throw new Error('SEMA_USER_DATA is required')
const endpoint = process.env.CDP ?? 'http://127.0.0.1:9338'
const outDir =
  process.env.SEMA_SMOKE_SHOTS ?? process.env.SHOT_DIR ?? join(tmpdir(), 'sema-smoke', 't28-shots')
await mkdir(outDir, { recursive: true })

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
setTimeout(() => {
  console.error('smoke timed out')
  process.exit(1)
}, 150_000)
const failures: string[] = []
function check(condition: unknown, label: string, detail: string | null | undefined = ''): void {
  if (condition) console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`)
  else {
    failures.push(label)
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function listTargets(): Promise<CdpTarget> {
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

const target = await listTargets()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise<void>((resolve, reject) => {
  ws.addEventListener('open', () => resolve(), { once: true })
  ws.addEventListener('error', reject, { once: true })
})

let nextId = 1
const pending = new Map<number, PendingCall>()
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data as string) as CdpMessage
  if (message.id && pending.has(message.id)) {
    const call = pending.get(message.id)!
    pending.delete(message.id)
    if (message.error) call.reject(new Error(message.error.message))
    else call.resolve(message.result as CdpResult)
  }
})

function send(method: string, params: Record<string, unknown> = {}): Promise<CdpResult> {
  nextId += 1
  const id = nextId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate<T = unknown>(expression: string): Promise<T> {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  })
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
  }
  return result.result?.value as T
}

async function waitFor(expression: string, label: string, timeout = 15_000): Promise<boolean> {
  const started = Date.now()
  for (;;) {
    try {
      if (await evaluate(expression)) return true
    } catch {
      // The page may still be booting.
    }
    if (Date.now() - started > timeout) {
      check(false, label, `timed out after ${timeout}ms`)
      return false
    }
    await sleep(80)
  }
}

async function waitText(text: string, label: string, timeout = 15_000): Promise<boolean> {
  return waitFor(
    `document.querySelector('main')?.innerText.includes(${JSON.stringify(text)})`,
    label,
    timeout
  )
}

async function screenshot(name: string): Promise<void> {
  const result = await send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(outDir, `${name}.png`), Buffer.from(result.data ?? '', 'base64'))
}

function mainText(): Promise<string> {
  return evaluate(`document.querySelector('main')?.innerText ?? ''`)
}

function clickText(text: string): Promise<boolean> {
  return evaluate(`(() => {
    const wanted = ${JSON.stringify(text)};
    const buttons = [...document.querySelectorAll('main button')];
    const element =
      buttons.find((entry) => (entry.innerText || '').trim() === wanted) ??
      buttons.find((entry) => (entry.innerText || '').includes(wanted));
    if (!element) return false;
    element.click();
    return true;
  })()`)
}

function setAnswer(value: string): Promise<boolean> {
  return evaluate(`(() => {
    const input = document.querySelector('main textarea');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
}

function answerValue(): Promise<string | null> {
  return evaluate(`document.querySelector('main textarea')?.value ?? null`)
}

function historyRows(): Promise<string[]> {
  return evaluate(`[...document.querySelectorAll('main ul > li')].map((row) => row.innerText)`)
}

async function drillRecords(): Promise<string[]> {
  let names: string[]
  try {
    names = await readdir(join(userData, 'profiles', 'p1', 'drills'))
  } catch {
    return []
  }
  return names.filter((name) => name.endsWith('.json')).sort()
}

async function readDrillRecords(): Promise<DrillSession[]> {
  const records: DrillSession[] = []
  for (const name of await drillRecords()) {
    records.push(
      JSON.parse(
        await readFile(join(userData, 'profiles', 'p1', 'drills', name), 'utf8')
      ) as DrillSession
    )
  }
  return records
}

async function answerAndSubmit(mark = 'fixed'): Promise<boolean> {
  const original = await answerValue()
  await setAnswer(`${String(original)} ${mark}`)
  await clickText('提交')
  return waitText('当时的建议', `judgement for ${mark}`)
}

await send('Runtime.enable')
await send('Page.enable')

// 1. The empty state comes from the range header link, before any round.
await waitFor(`Boolean(document.querySelector('aside nav'))`, 'app shell boots')
await evaluate(`document.querySelectorAll('aside nav button')[1].click()`)
await waitFor(`Boolean(document.querySelector('main input[type="search"]'))`, 'journal opens')
await clickText('开始专项练习')
await waitText('专项练习', 'drills range opens')
check((await mainText()).includes('练习记录 · 0'), 'the range header link counts zero records')

await clickText('练习记录 · 0')
await waitText('还没有练习记录。完成一轮练习后，这里会保留每一轮。', 'empty history opens')
const empty = await mainText()
check(
  empty.includes('还没有练习记录。完成一轮练习后，这里会保留每一轮。'),
  'the settled empty copy renders'
)
check(empty.includes('返回专项练习'), 'the empty history offers 返回专项练习')
await screenshot('history-empty')
await clickText('返回专项练习')
await waitText('开始练习', 'back to the range')

// 2. A full round: 6 exercises, all solved, no hints.
await clickText('开始练习')
await waitText('第 1 题 / 共 6 题', 'full round starts', 25_000)
for (let index = 1; index <= 6; index += 1) {
  if (index > 1) await waitText(`第 ${index} 题 / 共 6 题`, `exercise ${index} opens`)
  check(await answerAndSubmit('fixed'), `exercise ${index} is judged`)
  if (index < 6) await clickText('下一题')
}
await waitText('看小结', 'the last exercise comes back')
await clickText('看小结')
await waitText('已记录 6 题', 'full-round summary opens')
const fullSummary = await mainText()
check(fullSummary.includes('6 选 · 6 题'), 'the live summary states 6 chosen · 6 exercises')
check(fullSummary.includes('查看练习记录'), 'the summary links to practice history')
await clickText('查看练习记录')
await waitText('练习记录存在本机', 'history opens from the summary')
await waitFor(`document.querySelectorAll('main ul > li').length === 1`, 'one history row')
const firstHistory = await historyRows()
check(firstHistory[0]?.includes('常错优先'), 'the row keeps the scope', firstHistory[0])
check(firstHistory[0]?.includes('6 选 · 6 题'), 'the row shows chosen · actual length')
check(/6 改对了/u.test(firstHistory[0] ?? ''), 'the row counts solved')
check(firstHistory[0]?.includes('没有打开当时的解释'), 'the row shows hint use')
await screenshot('history-one-row')
await clickText('返回专项练习')
await waitText('开始练习', 'back to the range after one round')

// 3. An early-ended round: 12 chosen, the first exercise partial, then 结束本轮.
await clickText('全部错题')
await waitText('从最近的错题开始', 'all scope')
await clickText('12 题')
await clickText('开始练习')
await waitFor(
  `[...document.querySelectorAll('main')].some((entry) => /第 1 题 \\/ 共 \\d+ 题/u.test(entry.innerText || ''))`,
  'early round starts',
  25_000
)
const preparedText = await evaluate<string>(
  `document.querySelector('main')?.innerText.match(/第 1 题 \\/ 共 (\\d+) 题/u)?.[1] ?? ''`
)
const prepared = Number(preparedText)
check(prepared > 1, 'the early round prepared more than one exercise', String(prepared))
await clickText('当时的解释')
check(
  await waitFor(
    `![...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '当时的解释')`,
    'the explanation opens'
  ),
  'hint use is recorded for the early round'
)
const partialOpened = await answerValue()
await setAnswer(`${String(partialOpened)} PARTIAL`)
await clickText('提交')
await waitText('还差一点', 'partial verdict', 20_000)
await clickText('结束本轮')
await waitText('已记录 1 题', 'early-ended summary opens', 20_000)
const earlySummary = await mainText()
check(
  earlySummary.includes(`12 选 · 1 / ${prepared} 题`),
  'the early-ended summary uses 12 选 · 1 / N 题'
)
await clickText('查看练习记录')
await waitFor(`document.querySelectorAll('main ul > li').length === 2`, 'two history rows')
const rows = await historyRows()
const newest = rows[0] ?? ''
const oldest = rows[1] ?? ''
check(newest.includes('全部错题'), 'the newest row is the second round', newest)
check(newest.includes(`12 选 · 1 / ${prepared} 题`), 'the newest row shows the early-ended length')
check(/1 还差一点/u.test(newest), 'the newest row counts the partial verdict')
check(newest.includes('用了 1 次当时的解释'), 'the newest row shows hint use')
check(
  oldest.includes('常错优先') && oldest.includes('6 选 · 6 题'),
  'the oldest row is the full round'
)
check(rows.indexOf(newest) < rows.indexOf(oldest), 'rows are newest first')
await screenshot('history-two-rows')

// 4. Open the early-ended row: the stored round is read-only.
await evaluate(`document.querySelectorAll('main ul > li button')[0].click()`)
await waitText('已记录 1 题', 'history detail opens')
const detail = await mainText()
check(detail.includes(`12 选 · 1 / ${prepared} 题`), 'the detail keeps the early-ended length')
check(detail.includes('返回练习记录'), 'the detail offers 返回练习记录')
check(!detail.includes('再练一轮'), 'the stored round offers no 再练一轮')
check(!detail.includes('回到错题本'), 'the stored round offers no 回到错题本')
check(!detail.includes('查看练习记录'), 'the stored round does not link back to itself')
await evaluate(`document.querySelector('main details summary').click()`)
check(
  await waitFor(
    `document.querySelector('main details')?.innerText.includes('PARTIAL')`,
    'the stored answer is visible'
  ),
  'the stored answer and reference expand'
)
const expanded = await mainText()
check(
  expanded.includes('原句') && expanded.includes('当时的建议'),
  'the expanded detail includes every exercise field'
)
check(expanded.includes('判断'), 'the expanded detail keeps the judgement')
await screenshot('history-detail')
await clickText('返回练习记录')
await waitText('全部错题', 'back to the history list')

// 5. The journal marker: collapsed, after the category, and on an excluded row.
const records = await readDrillRecords()
check(
  records.length === 2,
  'history reads the two session records',
  records.map((r) => r.id).join(',')
)
check(
  records.every((record) => Array.isArray(record.sourceEventIds)),
  'the records keep sourceEventIds for the journal marker'
)
const promisedIds = new Set(records.flatMap((record) => record.sourceEventIds))

await evaluate(`document.querySelectorAll('aside nav button')[1].click()`)
await waitFor(`Boolean(document.querySelector('main input[type="search"]'))`, 'journal opens again')
// 全部 keeps an older round's event on screen; the marker is all-time.
await clickText('全部')
const markerTarget = await evaluate<PracticeMarker | null>(`window.sema.journal.list({
  profileId: 'p1',
  range: 'all'
}).then((result) => {
  const row = result.rows.find((entry) => entry.practiceCount > 0 && !entry.excluded);
  return row ? { eventId: row.eventId, practiceCount: row.practiceCount } : null;
})`)
check(typeof markerTarget?.eventId === 'string', 'a practiced event is on the journal page')
check(
  typeof markerTarget?.eventId === 'string' && promisedIds.has(markerTarget.eventId),
  'the marked journal row comes from a drill record'
)
const markText = `练过 ${markerTarget?.practiceCount ?? 1} 次`
await waitText(markText, 'the collapsed journal row shows the practice mark')
const markerRow = await evaluate<MarkerRow | null>(`(() => {
  const row = [...document.querySelectorAll('main ul > li')].find((entry) =>
    (entry.innerText || '').includes(${JSON.stringify(markText)})
  );
  if (!row) return null;
  return {
    collapsed: row.querySelector('button[aria-expanded="false"]') !== null,
    text: row.innerText
  };
})()`)
check(markerRow?.collapsed === true, 'the mark is visible while the row is collapsed')
check(
  markerRow?.text?.includes('·') === true &&
    (markerRow?.text?.indexOf('·') ?? 0) < (markerRow?.text?.indexOf(markText) ?? 0),
  'the mark follows a dot separator'
)
await screenshot('journal-marker')

const excluded = await evaluate<boolean>(`window.sema.journal.exclude({
  profileId: 'p1',
  eventId: ${JSON.stringify(markerTarget?.eventId ?? '')},
  outcome: 'agreed'
}).then(() => true).catch(() => false)`)
check(excluded === true, 'a practiced event is excluded for the marker check')
await waitFor(
  `[...document.querySelectorAll('main ul > li')].some((entry) =>
    (entry.innerText || '').includes(${JSON.stringify(markText)}) &&
    (entry.innerText || '').includes('已排除')
  )`,
  'the excluded row keeps the practice mark'
)
const excludedRow = await evaluate<string>(`(() => {
  const row = [...document.querySelectorAll('main ul > li')].find((entry) =>
    (entry.innerText || '').includes(${JSON.stringify(markText)}) &&
    (entry.innerText || '').includes('已排除')
  );
  return row?.innerText ?? '';
})()`)
check(
  excludedRow.includes(markText) && excludedRow.includes('已排除'),
  'the excluded row keeps both marks'
)
await screenshot('journal-marker-excluded')
await screenshot('journal-marker-excluded')

// 6. The range count stays in step with the records.
await evaluate(`document.querySelectorAll('aside nav button')[2].click()`)
await waitText('练习记录 · 2', 'the range counts both rounds', 10_000)

console.log(`\nScreenshots: ${outDir}`)
if (failures.length > 0) {
  console.error(`\n${failures.length} failed check(s): ${failures.join(' | ')}`)
  process.exit(1)
}
process.exit(0)
