import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DrillSession } from '../packages/shared/src/drills.ts'

/**
 * Electron smoke for 专项练习 (#24).
 *
 * Expects a seeded profile (scripts/smoke-seed.ts), a local mock endpoint
 * (scripts/mock-llm.ts), and the app running with CDP. It drives the range,
 * every verdict, the unchanged guard, a failed judging call with skip, an
 * early end, the summary, the session record, navigation restoration of live
 * generation and judges, and the no-document/no-journal invariants.
 *
 * Usage:
 *   USER_DATA=<dir> CDP=http://127.0.0.1:9334 MOCK=http://127.0.0.1:9477 \
 *     node scripts/smoke-drills.ts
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

interface TreeSnapshot {
  files: string[]
  hashes: Record<string, string>
}

interface RangeView {
  header: string
  weak: string | null | undefined
  all: string | null | undefined
  pick: string | null | undefined
  length6: string | null | undefined
  text: string
}

interface HandoffView {
  trigger: string
  note: string
}

interface ProgressView {
  now: string | null
  min: string | null
  max: string | null
  text: string | null
}

interface RoundBarView {
  text: string
  pips: number
  marks: number
  textarea: string | null
  sentence: string | null
  reference: boolean
  explanationButton: boolean
}

interface VerdictView {
  text: string
  pips: (string | null)[]
}

interface SolvedView extends VerdictView {
  progress: string | null | undefined
}

interface SummaryView {
  text: string
  counts: { label: string; value: string }[]
  details: number
}

interface MockStats {
  judgeCalls: number
}

const userData: string = process.env.USER_DATA ?? ''
if (!userData) throw new Error('USER_DATA is required')
const endpoint = process.env.CDP ?? 'http://127.0.0.1:9334'
const mock = process.env.MOCK ?? 'http://127.0.0.1:9477'
const outDir =
  process.env.SEMA_SMOKE_SHOTS ?? process.env.SHOT_DIR ?? join(tmpdir(), 'sema-smoke', 't24-shots')
await mkdir(outDir, { recursive: true })

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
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

async function waitFor(expression: string, label: string, timeout = 12_000): Promise<boolean> {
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

async function waitText(text: string, label: string, timeout = 12_000): Promise<boolean> {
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

/** A viewport-only shot at a narrow width, using the same capture helper. */
async function narrowShot(name: string, width = 600, height = 820): Promise<void> {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false
  })
  await sleep(200)
  await screenshot(name)
  await send('Emulation.clearDeviceMetricsOverride')
  await sleep(120)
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

function pressed(text: string): Promise<boolean> {
  return evaluate(`(() => {
    const button = [...document.querySelectorAll('main button')].find(
      (entry) => (entry.innerText || '').trim() === ${JSON.stringify(text)}
    );
    return button?.getAttribute('aria-pressed') === 'true';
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

function explanationIsOpen(): Promise<boolean> {
  return evaluate(
    `[...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '当时的解释')`
  )
}

function pipStatuses(): Promise<(string | null)[]> {
  return evaluate(
    `[...document.querySelectorAll('main [data-drill-status]')].map((entry) => entry.getAttribute('data-drill-status'))`
  )
}

function progressState(): Promise<ProgressView | null> {
  return evaluate(`(() => {
    const bar = document.querySelector('main [role="progressbar"]');
    if (!bar) return null;
    return {
      now: bar.getAttribute('aria-valuenow'),
      min: bar.getAttribute('aria-valuemin'),
      max: bar.getAttribute('aria-valuemax'),
      text: bar.getAttribute('aria-valuetext')
    };
  })()`)
}

async function mockStats(): Promise<MockStats> {
  return (await (await fetch(`${mock}/__stats`)).json()) as MockStats
}

interface RoundStateView {
  sessionId: string
  judgeRunId: string | null
  exercises: { sourceEventId: string; sentence: string }[]
  attempts: { sourceEventId: string; status: string; verdict?: string | null }[]
}

function roundState(): Promise<RoundStateView | null> {
  return evaluate<RoundStateView | null>(
    `window.sema.drills.roundState({ profileId: 'p1' }).catch(() => null)`
  )
}

function generationStatus(): Promise<string | null> {
  return evaluate<string | null>(
    `window.sema.drills.generationState('p1').then((state) => state?.status ?? null).catch(() => null)`
  )
}

function judgeStatus(runId: string): Promise<string | null> {
  return evaluate<string | null>(
    `window.sema.drills.judgeState(${JSON.stringify(runId)}).then((state) => state?.status ?? null).catch(() => null)`
  )
}

async function chooseCategory(category: string): Promise<boolean> {
  const opened = await evaluate(
    `(() => { const trigger = document.querySelector('main button[aria-haspopup="listbox"]'); if (!trigger) return false; trigger.click(); return true; })()`
  )
  if (!opened) return false
  await waitFor(`Boolean(document.querySelector('main [role="listbox"]'))`, 'category picker opens')
  const chosen = await evaluate<boolean>(`(() => {
    const options = [...document.querySelectorAll('main [role="listbox"] button')];
    const option = options.find((entry) => (entry.innerText || '').includes(${JSON.stringify(category)}));
    if (!option) return false;
    option.click();
    return true;
  })()`)
  return chosen
}

async function snapshotTree(dir: string): Promise<TreeSnapshot> {
  let names: string[]
  try {
    names = await readdir(dir, { recursive: true })
  } catch {
    return { files: [], hashes: {} }
  }
  const files: string[] = []
  const hashes: Record<string, string> = {}
  for (const name of names.sort()) {
    const path = join(dir, name)
    const info = await stat(path)
    if (!info.isFile()) continue
    files.push(name)
    hashes[name] = createHash('sha256')
      .update(await readFile(path))
      .digest('hex')
  }
  return { files, hashes }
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

async function readDrillRecord(name: string): Promise<DrillSession> {
  return JSON.parse(
    await readFile(join(userData, 'profiles', 'p1', 'drills', name), 'utf8')
  ) as DrillSession
}

await send('Runtime.enable')
await send('Page.enable')

// 1. The range opens from the journal header with 常错优先.
await waitFor(`Boolean(document.querySelector('aside nav'))`, 'app shell boots')
await evaluate(`document.querySelectorAll('aside nav button')[1].click()`)
await waitFor(`Boolean(document.querySelector('main input[type="search"]'))`, 'journal opens')
await clickText('开始专项练习')
await waitFor(
  `document.querySelector('main header')?.innerText.includes('专项练习')`,
  'drills range opens from the journal header'
)
const range = await evaluate<RangeView>(`({
  header: document.querySelector('main header')?.innerText ?? '',
  weak: [...document.querySelectorAll('main button')].find((button) => (button.innerText || '').trim() === '常错优先')?.getAttribute('aria-pressed'),
  all: [...document.querySelectorAll('main button')].find((button) => (button.innerText || '').trim() === '全部错题')?.getAttribute('aria-pressed'),
  pick: [...document.querySelectorAll('main button')].find((button) => (button.innerText || '').trim() === '自己挑')?.getAttribute('aria-pressed'),
  length6: [...document.querySelectorAll('main button')].find((button) => (button.innerText || '').trim() === '6 题')?.getAttribute('aria-pressed'),
  text: document.querySelector('main')?.innerText ?? ''
})`)
check(range.header.includes('专项练习'), 'page header is 专项练习', range.header.split('\n')[0])
check(range.weak === 'true', 'journal header handoff preselects 常错优先')
check(range.all === 'false' && range.pick === 'false', 'only one scope is pressed')
check(range.length6 === 'true', 'round length defaults to 6')
check(/可练的句子 \d+ 句/u.test(range.text), 'range states the distinct sentence count')
check(
  range.text.includes('同一句只出一次；同一类错、同一处引用也只出一次。'),
  'range states the dedupe rule'
)
check(
  range.text.includes('练习记录存在本机；不会改文档，也不会写错题本'),
  'range states that records are local and nothing else is written'
)
check(
  range.text.includes('（已排除的 1 条不参与）'),
  'range states the excluded count when applicable'
)
check(range.text.includes('练习记录 · 0'), 'practice history link shows its count')
await screenshot('range-default')

// 2. A journal row hands over 自己挑 + its category.
await evaluate(`document.querySelectorAll('aside nav button')[1].click()`)
await waitFor(`Boolean(document.querySelector('main input[type="search"]'))`, 'journal again')
await evaluate(`(() => {
  const row = [...document.querySelectorAll('main ul > li')].find((entry) =>
    (entry.innerText || '').includes('buyed')
  );
  row?.querySelector('button[aria-expanded]')?.click();
  return Boolean(row);
})()`)
await waitFor(
  `[...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '练这一类')`,
  'row actions expand'
)
await clickText('练这一类')
await waitFor(
  `[...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '自己挑' && button.getAttribute('aria-pressed') === 'true')`,
  'row handoff preselects 自己挑'
)
const pickHandoff = await evaluate<HandoffView>(`({
  trigger: document.querySelector('main button[aria-haspopup="listbox"]')?.innerText ?? '',
  note: document.querySelector('main')?.innerText ?? ''
})`)
check(
  pickHandoff.trigger.includes('时态'),
  'row handoff carries the row category',
  pickHandoff.trigger
)
check(
  pickHandoff.note.includes('只练这一类，其他类别不参与。'),
  'pick scope states its strict filter'
)

// 3. Scopes and the capped round length.
await clickText('全部错题')
await waitFor(`document.querySelector('main')?.innerText.includes('从最近的错题开始')`, 'all scope')
await clickText('12 题')
await waitText('这一轮会短一些', '12 caps to the distinct sentences')
const capped = await evaluate<string>(
  `document.querySelector('main')?.innerText.match(/只有 \\d+ 句不同的句子/u)?.[0] ?? ''`
)
check(capped.length > 0, 'capped copy states the actual distinct count', capped)
check(await pressed('12 题'), '12 remains the chosen length while capped')

await clickText('自己挑')
await waitFor(`document.querySelector('main')?.innerText.includes('只练这一类')`, 'pick scope')
check(await chooseCategory('冠词'), 'category picker chooses 冠词')
await waitText('可练的句子 1 句', 'a one-sentence category caps to one')
check(await pressed('自己挑'), '自己挑 stays selected after choosing a category')

await clickText('常错优先')
await clickText('6 题')
await waitFor(
  `document.querySelector('main')?.innerText.includes('按近 8 周')`,
  'back to weak-first'
)
check((await drillRecords()).length === 0, 'no drill record exists before a round')

// 4. Generation: failure, retry, and the status-only run frame.
const journalBefore = await snapshotTree(join(userData, 'profiles', 'p1', 'journal'))
const documentsBefore = await snapshotTree(join(userData, 'profiles', 'p1', 'documents'))

await clickText('开始练习')
await waitText('服务出错（5xx）', 'first generation failure', 10_000)
check(
  await evaluate(
    `[...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '重试')`
  ),
  'a failed generation offers 重试 and keeps the range'
)
check((await drillRecords()).length === 0, 'a failed generation writes no record')

// Cancel is the only exit from generation: it returns to the range and writes nothing.
await clickText('重试')
await waitText('正在出题…', 'a retry starts generating', 4_000)
await clickText('取消')
await waitFor(
  `![...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '取消') && [...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '开始练习')`,
  'cancel returns to the range'
)
check((await drillRecords()).length === 0, 'a cancelled generation writes no record')

await clickText('开始练习')
const observed = new Set<string>()
const started = Date.now()
while (Date.now() - started < 20_000) {
  const text = await mainText()
  if (text.includes('正在出题…')) observed.add('generating')
  const prepared = text.match(/已准备 \d+ \/ \d+/u)
  if (prepared) observed.add(prepared[0])
  if (text.includes('第 1 题 / 共 6 题')) {
    observed.add('ready')
    break
  }
  if (text.includes('服务出错')) {
    observed.add('failed-again')
    break
  }
  await sleep(30)
}
check(observed.has('generating'), 'generation reports 正在出题…')
check(
  [...observed].filter((value) => value.startsWith('已准备')).length >= 2,
  'generation reports progressive 已准备 n / N',
  [...observed].join(' | ')
)
check(observed.has('ready'), 'generation reaches the round', [...observed].join(' | '))

const sessionBar = await evaluate<RoundBarView>(`({
  text: document.querySelector('main')?.innerText ?? '',
  pips: document.querySelectorAll('main [data-drill-status]').length,
  marks: document.querySelectorAll('main mark').length,
  textarea: document.querySelector('main textarea')?.value ?? null,
  sentence: document.querySelector('main [data-testid="drill-sentence"]')?.innerText ?? null,
  reference: (document.querySelector('main')?.innerText ?? '').includes('当时的建议'),
  explanationButton: [...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '当时的解释')
})`)
check(
  sessionBar.text.includes('常错优先') && sessionBar.text.includes('第 1 题 / 共 6 题'),
  'sticky bar carries scope and position'
)
check(sessionBar.text.includes('结束本轮'), 'sticky bar offers 结束本轮')
check(sessionBar.pips === 6, 'one pip per exercise in the round', String(sessionBar.pips))
check(
  sessionBar.marks === 1,
  'the sentence carries exactly one target span',
  String(sessionBar.marks)
)
check(
  sessionBar.textarea !== null && sessionBar.textarea === sessionBar.sentence,
  'the answer is prefilled with the original sentence'
)
check(!sessionBar.reference, 'the reference fix stays hidden before assessment')
check(sessionBar.explanationButton, '当时的解释 is opt-in')
check(
  sessionBar.text.includes('只改加下划线的这一处；句子里其他地方先不动。'),
  'the fixed instruction is on the exercise'
)
const progress = await progressState()
check(
  progress?.now === '0' && progress?.max === '6' && progress?.min === '0',
  'progressbar starts at 0 / 6',
  JSON.stringify(progress)
)
await screenshot('exercise-start')

// 5. The unchanged guard never sends a request.
const judgeBefore = (await mockStats()).judgeCalls
await clickText('当时的解释')
await waitFor(
  `![...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '当时的解释')`,
  'the explanation opens and stays open'
)
await clickText('提交')
await waitText('句子还没有改动', 'unchanged answer is caught locally')
check(
  (await mockStats()).judgeCalls === judgeBefore,
  'the unchanged sentence sends no judging call'
)

// 6. 改对了, with the reference and hint use.
let original = await answerValue()
await setAnswer(`${String(original)} again`)
await clickText('提交')
await waitText('改对了', 'solved verdict', 15_000)
const solvedView = await evaluate<SolvedView>(`({
  text: document.querySelector('main')?.innerText ?? '',
  pips: [...document.querySelectorAll('main [data-drill-status]')].map((entry) => entry.getAttribute('data-drill-status')),
  progress: (() => { const bar = document.querySelector('main [role="progressbar"]'); return bar?.getAttribute('aria-valuenow'); })()
})`)
check(solvedView.text.includes('当时的建议'), 'a judgement reveals 当时的建议')
check(solvedView.text.includes('不必一字不差'), 'the suggestion carries 不必一字不差')
check(solvedView.text.includes('改对了，意思没有变。'), 'the L1 note is shown')
check(solvedView.pips[0] === 'solved', 'the solved pip is black', solvedView.pips.join(','))
check(
  solvedView.progress === '1',
  'the progressbar counts the recorded exercise',
  solvedView.progress
)
await screenshot('assessed-solved')

// 7. 还差一点, then a retry keeps the explanation and reference visible.
await clickText('下一题')
await waitText('第 2 题 / 共 6 题', 'second exercise')
await clickText('当时的解释')
original = await answerValue()
await setAnswer(`${String(original)} PARTIAL`)
await clickText('提交')
const pendingSeen = await waitText('正在判断…', 'judging shows a pending state', 4_000)
check(pendingSeen, 'judging locks the answer with a pending line')
await clickText('取消')
await waitFor(
  `![...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '取消') && [...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '提交')`,
  'cancel returns the answer to the form'
)
check(
  (await answerValue()) === `${String(original)} PARTIAL`,
  'cancelling a judging call keeps the answer'
)
await clickText('提交')
await waitText('还差一点', 'partial verdict', 15_000)
const partialView = await evaluate<VerdictView>(`({
  text: document.querySelector('main')?.innerText ?? '',
  pips: [...document.querySelectorAll('main [data-drill-status]')].map((entry) => entry.getAttribute('data-drill-status'))
})`)
check(partialView.pips[1] === 'partial', 'the partial pip is red', partialView.pips.join(','))
check(partialView.text.includes('当时的建议'), 'partial keeps the reference visible')
check(!(await explanationIsOpen()), 'the opened explanation stays open through assessment')
await clickText('再试一次')
await waitFor(`Boolean(document.querySelector('main textarea'))`, 'retry returns to the form')
const retryView = await mainText()
check(retryView.includes('当时的建议'), 'retry keeps the reference visible')
await setAnswer(`${String(original)} FIXED`)
await clickText('提交')
await waitText('改对了', 'judgement replaces the partial', 15_000)
check((await pipStatuses())[1] === 'solved', 'the last judgment wins in the pip')

// 8. 意思变了.
await clickText('下一题')
await waitText('第 3 题 / 共 6 题', 'third exercise')
original = await answerValue()
await setAnswer(`${String(original)} OFFTARGET`)
await clickText('提交')
await waitText('意思变了', 'off-target verdict', 15_000)
check((await pipStatuses())[2] === 'offTarget', 'the off-target pip is red')

// 9. A failed judging call keeps the answer; skip records a skip and reveals both.
await clickText('下一题')
await waitText('第 4 题 / 共 6 题', 'fourth exercise')
original = await answerValue()
await setAnswer(`${String(original)} FAILJUDGE`)
await clickText('提交')
await waitText('服务出错（5xx）', 'judging failure', 15_000)
check(
  await evaluate(
    `[...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '跳过这题')`
  ),
  'a failed judging call offers 跳过这题'
)
check(
  await evaluate(
    `[...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '检查连接')`
  ),
  'a failed judging call offers 检查连接'
)
check((await answerValue()) !== null, 'the answer is kept after a failed judging call')
await clickText('跳过这题')
await waitText('已跳过', 'skip recorded', 10_000)
const skippedView = await evaluate<VerdictView>(`({
  text: document.querySelector('main')?.innerText ?? '',
  pips: [...document.querySelectorAll('main [data-drill-status]')].map((entry) => entry.getAttribute('data-drill-status'))
})`)
check(skippedView.pips[3] === 'skipped', 'the skipped pip is hatched', skippedView.pips.join(','))
check(skippedView.text.includes('当时的建议'), 'a skip reveals the reference')
check(!(await explanationIsOpen()), 'a skip reveals the explanation too')
await screenshot('assessed-skipped')

// 10. End the round early and read the summary.
await clickText('下一题')
await waitText('第 5 题 / 共 6 题', 'fifth exercise')
original = await answerValue()
await setAnswer(`${String(original)} fixed`)
await clickText('提交')
await waitText('改对了', 'fifth solved', 15_000)
await clickText('结束本轮')
await waitText('已记录 5 题', 'early end opens the summary', 15_000)
const summary = await evaluate<SummaryView>(`({
  text: document.querySelector('main')?.innerText ?? '',
  counts: [...document.querySelectorAll('main dl > div')].map((entry) => ({
    label: entry.querySelector('dt')?.innerText ?? '',
    value: entry.querySelector('dd')?.innerText ?? ''
  })),
  details: document.querySelectorAll('main details').length
})`)
check(summary.text.includes('6 选 · 5 / 6 题'), 'the summary states chosen / recorded / actual')
check(
  summary.text.includes('已存入本机练习记录 · 5 条。文档和错题本都没有被改动'),
  'the summary states the local save plainly'
)
check(
  summary.counts.find((row) => row.label === '改对了')?.value === '3' &&
    summary.counts.find((row) => row.label === '还差一点')?.value === '0' &&
    summary.counts.find((row) => row.label === '意思变了')?.value === '1' &&
    summary.counts.find((row) => row.label === '跳过')?.value === '1',
  'the summary counts all four verdicts',
  JSON.stringify(summary.counts)
)
check(summary.text.includes('用了 3 次当时的解释'), 'the summary states hint use')
check(summary.text.includes('这一轮 3 / 5 题改对了'), 'the takeaway is locally derived')
check(summary.details === 5, 'the summary has one expandable detail per recorded exercise')
check(summary.text.includes('查看练习记录'), 'the summary exposes the history link')
check(
  summary.text.includes('再练一轮') && summary.text.includes('回到错题本'),
  'the summary offers both exits'
)
await screenshot('summary')
await narrowShot('drill-summary-results-narrow', 600, 820)

await evaluate(`document.querySelector('main details summary').click()`)
const detail = await waitFor(
  `document.querySelector('main details')?.innerText.includes('当时的建议')`,
  'a detail expands'
)
check(detail, 'a detail shows the reference after expanding')

// 11. The session record and the no-write invariants.
const records = await drillRecords()
check(records.length === 1, 'one atomic session record was written', records.join(','))
const record = await readDrillRecord(records[0]!)
check(record.schemaVersion === 1, 'the record carries its schema version')
check(record.profileId === 'p1', 'the record belongs to the profile')
check(record.scope?.mode === 'weak-first', 'the record keeps the scope')
check(
  record.chosenLength === 6 && record.actualLength === 6,
  'the record keeps chosen and actual length'
)
check(record.endedEarly === true, 'an early end is recorded')
check(
  Array.isArray(record.sourceEventIds) && record.sourceEventIds.length === 6,
  'the record keeps sourceEventIds for rounds'
)
check(
  record.counts?.solved === 3 &&
    record.counts?.partial === 0 &&
    record.counts?.offTarget === 1 &&
    record.counts?.skipped === 1 &&
    record.counts?.hinted === 3 &&
    record.counts?.recorded === 5,
  'the record counts match the summary',
  JSON.stringify(record.counts)
)
check(record.attempts?.length === 5, 'the record keeps the judged and skipped attempts')
const partialAttempts = record.attempts.filter((entry) => entry.verdict === 'partial')
check(partialAttempts.length === 0, 'the retry replaced the partial judgment')
const secondAttempt = record.attempts.find((entry) => entry.verdict === 'solved' && entry.hintUsed)
check(Boolean(secondAttempt), 'hint use survives the retry')
check(
  record.attempts.every(
    (entry) =>
      typeof entry.sentence === 'string' &&
      typeof entry.instructionL1 === 'string' &&
      typeof entry.answer === 'string' &&
      typeof entry.answeredAt === 'string'
  ),
  'each attempt keeps its sentence, instruction, answer, and timestamp'
)

const journalAfter = await snapshotTree(join(userData, 'profiles', 'p1', 'journal'))
const documentsAfter = await snapshotTree(join(userData, 'profiles', 'p1', 'documents'))
check(
  JSON.stringify(journalAfter) === JSON.stringify(journalBefore),
  'the round never appends to journal/events.jsonl'
)
check(
  JSON.stringify(documentsAfter) === JSON.stringify(documentsBefore),
  'the round never writes a document'
)

// 12. Back to the journal: practice marks and the history count.
await clickText('回到错题本')
await waitFor(`Boolean(document.querySelector('main input[type="search"]'))`, 'back to the journal')
const practiceMarks = await evaluate<number>(
  `[...document.querySelectorAll('main ul > li')].filter((entry) => (entry.innerText || '').includes('练过 1 次')).length`
)
check(practiceMarks >= 1, 'the journal shows 练过 1 次 from the round', String(practiceMarks))
await evaluate(`document.querySelectorAll('aside nav button')[2].click()`)
await waitText('练习记录 · 1', 'the range counts the saved round', 10_000)

// 13. 再练一轮 keeps the scope and the chosen length; an empty round saves nothing.
await clickText('开始练习')
await waitText('第 1 题 / 共 6 题', 'a second round starts', 20_000)
const secondOriginal = await answerValue()
await setAnswer(`${String(secondOriginal)} again`)
await clickText('提交')
await waitText('改对了', 'second round judgement', 15_000)
await clickText('结束本轮')
await waitText('已记录 1 题', 'second summary', 15_000)
check((await drillRecords()).length === 2, 'the second round writes a second record')
await clickText('再练一轮')
await waitText('第 1 题 / 共 6 题', '再练一轮 starts the same scope + length', 20_000)
const againBar = await mainText()
check(
  againBar.includes('常错优先') && againBar.includes('共 6 题'),
  '再练一轮 keeps scope and length'
)
await clickText('结束本轮')
await waitText('可练的句子', 'an empty round returns to the range', 10_000)
check((await drillRecords()).length === 2, 'an empty round writes no record')
check((await mainText()).includes('练习记录 · 2'), 'the history count stays at two')

// 14. Navigation is not a finish action. A generation keeps running in main,
// a judge keeps its verdict or live state, and only 结束本轮 writes a record.
const recordsBeforeAway = (await drillRecords()).length
check(
  await evaluate<boolean>(`(() => {
    const start = [...document.querySelectorAll('main button')].find(
      (entry) => (entry.innerText || '').trim() === '开始练习'
    );
    const away = document.querySelectorAll('aside nav button')[1];
    if (!start || !away) return false;
    start.click();
    away.click();
    return true;
  })()`),
  'a round can be started and left in one turn'
)
const generationWhileAway = await generationStatus()
check(
  generationWhileAway === 'running',
  'navigation leaves the generation running in main',
  String(generationWhileAway)
)
await waitFor(
  `Boolean(document.querySelector('main input[type="search"]'))`,
  'the journal opens mid-generation'
)
check(
  (await drillRecords()).length === recordsBeforeAway,
  'navigation writes no premature session record'
)
await waitFor(
  `window.sema.drills.roundState({ profileId: 'p1' }).then((round) => Boolean(round && round.exercises.length > 0)).catch(() => false)`,
  'the generation settles off-surface',
  20_000
)
await evaluate(`document.querySelectorAll('aside nav button')[2].click()`)
await waitText('第 1 题 / 共 6 题', 'the generated round is restored on return', 12_000)
const restoredBar = await evaluate<RoundBarView>(`({
  text: document.querySelector('main')?.innerText ?? '',
  pips: document.querySelectorAll('main [data-drill-status]').length,
  textarea: document.querySelector('main textarea')?.value ?? null,
  sentence: document.querySelector('main [data-testid="drill-sentence"]')?.innerText ?? null
})`)
check(restoredBar.pips === 6, 'the restored round keeps all six pips', String(restoredBar.pips))
check(
  restoredBar.textarea !== null && restoredBar.textarea === restoredBar.sentence,
  'the restored round keeps the prefilled answer'
)
check((await drillRecords()).length === recordsBeforeAway, 'the restored round is still unsaved')
await clickText('结束本轮')
await waitText('可练的句子', 'an unsaved restored round ends explicitly', 10_000)
check(
  (await drillRecords()).length === recordsBeforeAway,
  'ending an unsaved round writes no record'
)

// A judge that settles off-surface restores its verdict on return.
await clickText('开始练习')
await waitText('第 1 题 / 共 6 题', 'a round for the off-surface judge starts', 20_000)
const judgeOriginal = await answerValue()
await setAnswer(`${String(judgeOriginal)} PARTIAL`)
check(
  await evaluate<boolean>(`(() => {
    const submit = [...document.querySelectorAll('main button')].find(
      (entry) => (entry.innerText || '').trim() === '提交'
    );
    const away = document.querySelectorAll('aside nav button')[1];
    if (!submit || !away) return false;
    submit.click();
    away.click();
    return true;
  })()`),
  'a judge can be submitted and left in one turn'
)
await waitFor(
  `Boolean(document.querySelector('main input[type="search"]'))`,
  'the journal opens mid-judge'
)
await waitFor(
  `window.sema.drills.roundState({ profileId: 'p1' }).then((round) => Boolean(round && round.attempts.some((attempt) => attempt.status === 'judged'))).catch(() => false)`,
  'the judge settles off-surface',
  15_000
)
await evaluate(`document.querySelectorAll('aside nav button')[2].click()`)
await waitText('还差一点', 'the off-surface verdict is restored on return', 12_000)
check((await pipStatuses())[0] === 'partial', 'the restored verdict keeps its pip')
check(
  (await drillRecords()).length === recordsBeforeAway,
  'the judged but unfinished round is still unsaved'
)

// A judge still live in main comes back with its Cancel action.
await clickText('下一题')
await waitText('第 2 题 / 共 6 题', 'the next exercise for the cancel check', 12_000)
const cancelOriginal = await answerValue()
await setAnswer(`${String(cancelOriginal)} again`)
await evaluate<boolean>(`(() => {
  const submit = [...document.querySelectorAll('main button')].find(
    (entry) => (entry.innerText || '').trim() === '提交'
  );
  const away = document.querySelectorAll('aside nav button')[1];
  if (!submit || !away) return false;
  submit.click();
  away.click();
  return true;
})()`)
await sleep(30)
await evaluate(`document.querySelectorAll('aside nav button')[2].click()`)
const liveJudgeId = (await roundState())?.judgeRunId ?? null
interface JudgeRestoreView {
  live: boolean
  verdict: boolean
  clicked: boolean
  text: string
}
let restored: JudgeRestoreView = { live: false, verdict: false, clicked: false, text: '' }
for (let attempt = 0; attempt < 24; attempt += 1) {
  restored = await evaluate<JudgeRestoreView>(`(() => {
    const text = document.querySelector('main')?.innerText ?? '';
    const live = text.includes('正在判断…');
    const button = [...document.querySelectorAll('main button')].find(
      (entry) => (entry.innerText || '').trim() === '取消'
    );
    const clicked = Boolean(live && button && !button.disabled);
    if (clicked) button!.click();
    return {
      live,
      verdict: text.includes('改对了') || text.includes('还差一点') || text.includes('意思变了'),
      clicked,
      text
    };
  })()`)
  if (restored.live || restored.verdict) break
}
check(
  restored.live || restored.verdict,
  'a judge interrupted by navigation is restored live or settled',
  JSON.stringify(restored)
)
if (restored.clicked) {
  check(Boolean(liveJudgeId), 'the restored judge keeps its run id', String(liveJudgeId))
  if (liveJudgeId) {
    await waitFor(
      `window.sema.drills.judgeState(${JSON.stringify(liveJudgeId)}).then((state) => state?.status === 'cancelled').catch(() => false)`,
      'the restored judge cancels',
      5_000
    )
    check((await answerValue()) !== null, 'cancelling the restored judge keeps the answer')
    const quiet = await evaluate<{ text: string; dashed: boolean }>(`(() => ({
      text: document.querySelector('main')?.innerText ?? '',
      dashed: [...document.querySelectorAll('main *')].some((element) =>
        getComputedStyle(element).borderStyle.split(' ').includes('dashed')
      )
    }))()`)
    check(!quiet.text.includes('改对了'), 'a cancelled judge leaves no verdict')
    check(!quiet.dashed, 'a cancelled judge leaves no dashed box')
  }
} else {
  // If the mock settled before the surface remounted, cancelling by run id
  // still proves an off-surface judge can be stopped without writing a record.
  const round = await roundState()
  const exercise = round?.exercises[1]
  if (round && exercise) {
    const runId = `smoke-judge-cancel-${Date.now()}`
    const answer = `${exercise.sentence} again`
    await evaluate<boolean>(`(() => {
      void window.sema.drills.judge({
        profileId: 'p1', sessionId: ${JSON.stringify(round.sessionId)},
        sourceEventId: ${JSON.stringify(exercise.sourceEventId)},
        answer: ${JSON.stringify(answer)}, hintUsed: false, runId: ${JSON.stringify(runId)}
      }).catch(() => {});
      return true;
    })()`)
    await evaluate(`document.querySelectorAll('aside nav button')[1].click()`)
    await evaluate(
      `window.sema.drills.cancelJudge({ profileId: 'p1', runId: ${JSON.stringify(runId)} })`
    )
    await waitFor(
      `window.sema.drills.judgeState(${JSON.stringify(runId)}).then((state) => state?.status === 'cancelled').catch(() => false)`,
      'an off-surface judge can be cancelled by run id',
      5_000
    )
    check(
      (await judgeStatus(runId)) === 'cancelled',
      'a judge cancelled off-surface settles quietly',
      String(await judgeStatus(runId))
    )
    await evaluate(`document.querySelectorAll('aside nav button')[2].click()`)
    await waitText('第 1 题 / 共 6 题', 'the round returns after the off-surface cancel', 12_000)
  }
}
await clickText('结束本轮')
await waitText('可练的句子', 'the round ends only through 结束本轮', 10_000)
check(
  (await drillRecords()).length === recordsBeforeAway,
  'none of the navigation checks wrote a session record'
)

const journalFinal = await snapshotTree(join(userData, 'profiles', 'p1', 'journal'))
const documentsFinal = await snapshotTree(join(userData, 'profiles', 'p1', 'documents'))
check(
  JSON.stringify(journalFinal) === JSON.stringify(journalBefore),
  'the whole smoke never appends to the journal'
)
check(
  JSON.stringify(documentsFinal) === JSON.stringify(documentsBefore),
  'the whole smoke never writes a document'
)

console.log(`\nScreenshots: ${outDir}`)
if (failures.length > 0) {
  console.log(`\n${failures.length} failure(s): ${failures.join(' | ')}`)
  process.exitCode = 1
} else {
  console.log('\nAll drill smoke checks passed.')
}
ws.close()
