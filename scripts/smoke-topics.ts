import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Document, DocumentSummary } from '../packages/shared/src/documents.ts'
import type { TopicRunState } from '../packages/shared/src/topics.ts'

const endpoint = process.env.CDP ?? 'http://127.0.0.1:9333'
const mock = process.env.MOCK ?? 'http://127.0.0.1:11437'
const outDir =
  process.env.SEMA_SMOKE_SHOTS ?? process.env.SHOT_DIR ?? join(tmpdir(), 'sema-smoke', 't23-shots')
await mkdir(outDir, { recursive: true })

interface MockState {
  requests: number
  aborted: number
}

interface MockRequest {
  system: string
  prompt: string
}

interface CdpTarget {
  type: string
  webSocketDebuggerUrl: string
}

interface CdpMessageError {
  message?: string
}

interface CdpRemoteObject {
  value?: unknown
}

interface CdpExceptionDetails {
  text?: string
  exception?: { description?: string }
}

interface CdpCallResult {
  data?: string
  result?: CdpRemoteObject
  exceptionDetails?: CdpExceptionDetails
}

interface CdpMessage {
  id?: number
  error?: CdpMessageError
  result?: CdpCallResult
}

interface PendingCall {
  resolve: (result: CdpCallResult) => void
  reject: (reason?: unknown) => void
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const failures: string[] = []
function check(condition: boolean | undefined, label: string, detail = ''): void {
  if (condition) console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`)
  else {
    failures.push(label)
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function mockJson<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${mock}${path}`, init)
  return response.json() as Promise<T>
}

async function setMode(mode: string): Promise<void> {
  await mockJson('/control', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode })
  })
}

async function waitForMockRequests(
  minimum: number,
  label: string,
  timeout = 5000
): Promise<boolean> {
  const started = Date.now()
  for (;;) {
    const state = await mockJson<MockState>('/state')
    if (state.requests >= minimum) return true
    if (Date.now() - started > timeout) {
      check(false, label, `mock never saw request ${minimum}`)
      return false
    }
    await sleep(80)
  }
}

async function listTargets(): Promise<CdpTarget> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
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
await new Promise<Event>((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})

let nextId = 1
const pending = new Map<number, PendingCall>()
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data as string) as CdpMessage
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)!
    pending.delete(message.id)
    if (message.error) reject(new Error(message.error.message))
    else resolve(message.result!)
  }
})

function send(method: string, params: Record<string, unknown> = {}): Promise<CdpCallResult> {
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

async function waitFor(expression: string, label: string, timeout = 10_000): Promise<boolean> {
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

async function screenshot(name: string): Promise<void> {
  const result = await send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(outDir, `${name}.png`), Buffer.from(result.data!, 'base64'))
}

/** A viewport-only shot at a narrow width, using the same capture helper. */
async function narrowShot(name: string, width = 680, height = 820): Promise<void> {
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

interface RowSnapshot {
  index: number
  text: string
  title: string
  titleLang: string
  prompt: string
  promptLang: string
  why: string
  whyLang: string
  chips: string[]
  target: string
  buttons: string[]
  useDisabled: boolean
}

interface HeaderSnapshot {
  buttons: string[]
  text: string
}

interface PanelSnapshot {
  title: string
  pressed: string[]
  text: string
  topicText: string
  inputs: { label: string; value: string }[]
}

interface ChipSnapshot {
  label: string
  pressed: string | null
}

interface BriefSnapshot {
  expanded?: string | null
  text: string
}

interface CreatedDocument {
  count: number
  newest: DocumentSummary
  document: Document
}

interface DuplicateDocument {
  id: string
  title: string
  targetWords: number
}

function clickText(text: string, scope = 'main'): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const wanted = ${JSON.stringify(text)};
    const buttons = [...document.querySelectorAll(${JSON.stringify(scope)} + ' button')];
    const element =
      buttons.find((entry) => (entry.innerText || '').trim() === wanted) ??
      buttons.find((entry) => (entry.innerText || '').trim().includes(wanted));
    if (!element || element.disabled) return false;
    element.click();
    return true;
  })()`)
}

function clickRowButton(index: number, text: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const row = document.querySelectorAll('main ol > li')[${index}];
    if (!row) return false;
    const button = [...row.querySelectorAll('button')].find(
      (entry) => (entry.innerText || '').trim() === ${JSON.stringify(text)}
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
}

function clickChip(text: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const panel = document.querySelector('main section[aria-label="调整出题条件"], main section[aria-label="Adjust topic conditions"]');
    if (!panel) return false;
    const button = [...panel.querySelectorAll('button[aria-pressed]')].find(
      (entry) => (entry.innerText || '').trim() === ${JSON.stringify(text)}
    );
    if (!button) return false;
    button.click();
    return true;
  })()`)
}

function setAdjustInput(value: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const panel = document.querySelector('main section[aria-label="调整出题条件"], main section[aria-label="Adjust topic conditions"]');
    const input = panel?.querySelector('input');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
}

function readRows(): Promise<RowSnapshot[]> {
  return evaluate<RowSnapshot[]>(`(() => {
    const norm = (value) => (value || '').replace(/\u00a0/g, ' ').trim();
    return [...document.querySelectorAll('main ol > li')].map((row, index) => {
      const title = row.querySelector('h2');
      const why = row.querySelector('p.border-s-2');
      const chips = [...row.querySelectorAll('span.rounded-full')].map((chip) => norm(chip.innerText));
      const target = [...row.querySelectorAll('span')].find((span) =>
        norm(span.innerText).includes('推荐') || norm(span.innerText).includes('recommendation')
      );
      const buttons = [...row.querySelectorAll('button')];
      return {
        index,
        text: norm(row.innerText),
        title: norm(title?.innerText),
        titleLang: title?.getAttribute('lang') || '',
        prompt: norm(title?.nextElementSibling?.innerText),
        promptLang: title?.nextElementSibling?.getAttribute('lang') || '',
        why: norm(why?.innerText),
        whyLang: why?.getAttribute('lang') || '',
        chips,
        target: norm(target?.innerText),
        buttons: buttons.map((button) => norm(button.innerText)),
        useDisabled: buttons.some(
          (button) =>
            (norm(button.innerText) === '用这篇' || norm(button.innerText) === 'Use this one') &&
            button.disabled
        )
      };
    });
  })()`)
}

function readPanel(): Promise<PanelSnapshot | null> {
  return evaluate<PanelSnapshot | null>(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return null;
    const inputs = [...dialog.querySelectorAll('input')];
    const topic = [...dialog.querySelectorAll('section')].find(
      (entry) => entry.getAttribute('aria-label') === '题目' || entry.getAttribute('aria-label') === 'Topic'
    );
    return {
      title: inputs[0]?.value ?? '',
      pressed: [...dialog.querySelectorAll('button[aria-pressed="true"]')].map((button) =>
        (button.innerText || '').trim()
      ),
      text: dialog.innerText,
      topicText: topic?.innerText ?? '',
      inputs: inputs.map((input) => ({ label: input.getAttribute('aria-label') || '', value: input.value }))
    };
  })()`)
}

function setPanelTitle(value: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const input = document.querySelector('[role="dialog"] input');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
}

function setPanelTarget(value: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const input = [...document.querySelectorAll('[role="dialog"] input')].find(
      (entry) => entry.getAttribute('aria-label') === '自定义字数' ||
        entry.getAttribute('aria-label') === 'Custom length'
    );
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
}

function clickDialogButton(text: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return false;
    const button = [...dialog.querySelectorAll('button')].find(
      (entry) => (entry.innerText || '').trim() === ${JSON.stringify(text)}
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
}

function nav(label: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const button = [...document.querySelectorAll('aside nav button')].find((entry) =>
      (entry.innerText || '').includes(${JSON.stringify(label)})
    );
    if (!button) return false;
    button.click();
    return true;
  })()`)
}

interface RunNoticeSnapshot {
  text: string
  buttons: string[]
}

function readRunNotice(title: string): Promise<RunNoticeSnapshot | null> {
  return evaluate<RunNoticeSnapshot | null>(`(() => {
    const notice = [...document.querySelectorAll('[role="status"]')].find((entry) =>
      (entry.innerText || '').includes(${JSON.stringify(title)})
    );
    if (!notice) return null;
    return {
      text: notice.innerText,
      buttons: [...notice.querySelectorAll('button')].map((button) => (button.innerText || '').trim())
    };
  })()`)
}

function clickNoticeAction(label: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const notice = [...document.querySelectorAll('[role="status"]')].find((entry) =>
      [...entry.querySelectorAll('button')].some(
        (button) => (button.innerText || '').trim() === ${JSON.stringify(label)}
      )
    );
    const button = [...(notice?.querySelectorAll('button') ?? [])].find(
      (entry) => (entry.innerText || '').trim() === ${JSON.stringify(label)}
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
}

function settledRows(count: number): string {
  return `(() => {
    const main = document.querySelector('main');
    if (!main) return false;
    const busy = main.innerText.includes('正在生成题目…') || main.innerText.includes('Generating a topic…') ||
      main.innerText.includes('正在保存题目…') || main.innerText.includes('Saving topics…');
    return !busy && main.querySelectorAll('ol > li').length === ${count};
  })()`
}

await send('Runtime.enable')
await send('Page.enable')

// 1. Enter 选题: an empty profile waits for Generate, then one batch settles
// status-only with no partial rows.
await waitFor(`Boolean(document.querySelector('aside nav'))`, 'app shell boots')
const idleRequests = (await mockJson<MockState>('/state')).requests
await nav('选题')
await waitFor(
  `document.querySelector('main')?.innerText.includes('生成一批题目')`,
  'an empty profile shows the explicit Generate state'
)
check(
  (await mockJson<MockState>('/state')).requests === idleRequests,
  'opening 选题 does not call the provider'
)
check((await readRows()).length === 0, 'the idle surface has no candidate cards')
await clickText('生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'Generate starts one batch'
)
const topicsOverlay = await evaluate<{
  position: string
  covers: boolean
  insideScroller: boolean
  text: string
} | null>(`(() => {
  const overlay = document.querySelector('main .surface-overlay');
  const parent = overlay?.parentElement ?? null;
  if (!overlay || !parent) return null;
  const rect = overlay.getBoundingClientRect();
  const bounds = parent.getBoundingClientRect();
  return {
    position: getComputedStyle(overlay).position,
    covers:
      Math.abs(rect.left - bounds.left) <= 1 &&
      Math.abs(rect.top - bounds.top) <= 1 &&
      Math.abs(rect.right - bounds.right) <= 1 &&
      Math.abs(rect.bottom - bounds.bottom) <= 1,
    insideScroller: Boolean(overlay.closest('.quiet-scroll')),
    text: overlay.innerText
  };
})()`)
check(
  topicsOverlay?.position === 'absolute' &&
    topicsOverlay.covers &&
    !topicsOverlay.insideScroller &&
    topicsOverlay.text.includes('正在生成题目…'),
  'the generating dialog covers the visible topics surface and stays outside its scroller',
  JSON.stringify(topicsOverlay)
)
check((await readRows()).length === 0, 'no partial candidate cards while running')
await narrowShot('topics-generating-full-surface-narrow')
await waitFor(settledRows(3), 'first batch settles with three rows')
const first = await readRows()
check(first.length === 3, 'a batch is three full-width rows', String(first.length))
const compactPrimary = await evaluate<{
  fontSize: string
  color: string
  background: string
} | null>(`(() => {
  const button = [...document.querySelectorAll('main ol > li button')].find(
    (entry) => (entry.innerText || '').trim() === '用这篇'
  );
  if (!button) return null;
  const style = getComputedStyle(button);
  return { fontSize: style.fontSize, color: style.color, background: style.backgroundColor };
})()`)
check(
  compactPrimary?.fontSize === '12.5px' && compactPrimary.color !== compactPrimary.background,
  'the compact topic action keeps its 12.5px label and accent ink',
  JSON.stringify(compactPrimary)
)
check(
  first.map((row) => row.title.match(/Batch \d+ topic (\d)/u)?.[1]).join(',') === '1,2,3',
  'rows keep the returned order',
  first.map((row) => row.title).join(' | ')
)
check(
  first.every((row) => row.titleLang === 'en' && row.promptLang === 'en'),
  'titles and prompts carry the target language'
)
check(
  first.every((row) => row.whyLang === 'zh-Hans'),
  'why lines carry the first language',
  first[0]?.whyLang
)
check(
  first[0]?.chips.includes('日常记叙') &&
    first[1]?.chips.includes('工作邮件') &&
    first[2]?.chips.includes('旅行随笔'),
  'the default batch spreads three scenarios',
  JSON.stringify(first.map((row) => row.chips))
)
check(
  first[0]?.chips.some((chip) => chip.includes('时态') && chip.includes('3')) &&
    first[1]?.chips.some((chip) => chip.includes('语序') && chip.includes('1')) &&
    first[2]?.chips.some((chip) => chip.includes('用词') && chip.includes('1')),
  'focus chips follow the 8-week top categories in frequency order',
  JSON.stringify(first.map((row) => row.chips))
)
check(
  first.every((row) => row.target === 'B1 推荐 · 100 词'),
  'rows use the B1 recommendation'
)

const header = await evaluate<HeaderSnapshot>(`(() => ({
  buttons: [...document.querySelectorAll('main header button')].map((button) => (button.innerText || '').trim()),
  text: document.querySelector('main header')?.innerText ?? ''
}))()`)
check(
  !header.buttons.some((label) => label.includes('上一批')),
  'the first batch has no one-step undo'
)
check(
  header.buttons.some((label) => label === '重新生成'),
  'the page header carries the primary Regenerate action',
  JSON.stringify(header.buttons)
)
const regenerateStyle = await evaluate<{ background: string; color: string } | null>(`(() => {
  const button = [...document.querySelectorAll('main header button')].find(
    (entry) => (entry.innerText || '').trim() === '重新生成'
  );
  if (!button) return null;
  const style = getComputedStyle(button);
  return { background: style.backgroundColor, color: style.color };
})()`)
check(
  regenerateStyle !== null &&
    regenerateStyle.background !== 'rgba(0, 0, 0, 0)' &&
    regenerateStyle.background !== regenerateStyle.color,
  'the header Regenerate action is filled like the other primary actions',
  JSON.stringify(regenerateStyle)
)
await screenshot('topics-first-batch')

// 2. The basis line is always visible and expands to every inferred input.
await waitFor(
  `document.querySelector('main')?.innerText.includes('依据')`,
  'the basis line is always visible'
)
await clickText('生成依据')
await waitFor(`Boolean(document.querySelector('main dl'))`, 'the basis expands')
const basisText = (
  await evaluate<string>(`document.querySelector('main dl')?.innerText ?? ''`)
).replace(/\u00a0/g, ' ')
check(basisText.includes('不读取你正在写的正文'), 'the basis names the unread draft')
check(basisText.includes('近 8 周'), 'the basis names the canonical 8-week window')
check(basisText.includes('避开 2 个已写过的题目'), 'the basis names the used-topic count')
check(basisText.includes('日常记叙 / 工作邮件 / 旅行随笔'), 'the basis names the profile scenarios')
check(
  basisText.includes('English') && basisText.includes('简体中文'),
  'the basis names both languages'
)
check(basisText.includes('British English'), 'the basis names the stored variety', basisText)
check(basisText.includes('B1') && basisText.includes('100 词'), 'the basis names level and target')
await screenshot('topics-basis')
await clickText('收起依据')

// 3. The request main built carries used topics, categories, and no user text.
const firstRequest = await mockJson<MockRequest>('/last')
const firstPrompt = `${firstRequest.system}\n${firstRequest.prompt}`
check(firstPrompt.includes('A used market story'), 'the prompt excludes a used topic title')
check(firstPrompt.includes('2 total'), 'the prompt carries the used-topic count')
check(firstPrompt.includes('时态 (3)'), 'the prompt carries the top category with its count')
check(firstPrompt.includes('100 words'), 'the prompt carries the level target length')
check(firstPrompt.includes('British English'), 'the prompt carries the stored variety')
check(
  firstPrompt.includes('Everyday story') &&
    firstPrompt.includes('Work email') &&
    firstPrompt.includes('Travel notes'),
  'the prompt carries the full scenario pool'
)
check(
  !firstPrompt.includes('Last weekend I go to a coffee shop') &&
    !firstPrompt.includes('Yesterday I went to a shop'),
  'the prompt never receives document or journal sentences'
)
check(!firstPrompt.includes('used-topic-1'), 'the prompt carries titles, not opaque used keys')

// 4. The example opening is read-only behind 看一个开头示例.
await clickRowButton(0, '看一个开头示例')
await waitFor(
  `document.querySelectorAll('main ol > li')[0]?.innerText.includes('Batch 1 model sentence 1')`,
  'the example opening expands'
)
const starterText = await evaluate<string>(`document.querySelectorAll('main ol > li')[0].innerText`)
check(starterText.includes('第 1 批第 1 句的释义'), 'the example opening carries its L1 gloss')
check(!starterText.includes('用这篇 Batch'), 'the example opening is not inserted anywhere')
await screenshot('topics-starter')
await clickRowButton(0, '收起')
await waitFor(
  `!document.querySelectorAll('main ol > li')[0]?.innerText.includes('Batch 1 model sentence 1')`,
  'the example opening collapses'
)

// 5. Same-brief 重新生成 dims the old batch and leaves a one-step undo.
await clickText('重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the full reroll starts'
)
await waitFor(
  `(() => {
    const batch = document.querySelector('main section[aria-label="题目批次"]');
    return batch ? Number(getComputedStyle(batch).opacity) < 0.6 : false;
  })()`,
  'a replacement batch dims the old one'
)
await waitFor(settledRows(3), 'the full reroll settles')
check(
  !(await readRows())[0]?.title.includes('Batch 1 topic'),
  'a full reroll replaces all three rows'
)
check(
  (await evaluate<boolean>(
    `[...document.querySelectorAll('main header button')].some((button) => (button.innerText || '').trim() === '上一批')`
  )) === true,
  'a successful same-brief reroll leaves 上一批'
)
await clickText('上一批')
await waitFor(
  `document.querySelectorAll('main ol > li')[0]?.innerText.includes('Batch 1 topic 1')`,
  'undo restores the previous batch'
)
check(
  (await evaluate<boolean>(
    `[...document.querySelectorAll('main header button')].some((button) => (button.innerText || '').trim() === '上一批')`
  )) === false,
  'undo is one step'
)

// 6. 调整: one refinement, scenario pin or free text, never both.
await clickText('调整')
await waitFor(
  `Boolean(document.querySelector('main section[aria-label="调整出题条件"]'))`,
  'the adjustment panel opens'
)
await clickChip('工作邮件')
check(
  (await evaluate<string>(
    `document.querySelector('main section[aria-label="调整出题条件"] input')?.value ?? ''`
  )) === '',
  'picking a scenario leaves the request empty'
)
await setAdjustInput('关于我养的猫')
const chipState = await evaluate<ChipSnapshot[]>(`(() => {
  const panel = document.querySelector('main section[aria-label="调整出题条件"]');
  return [...panel.querySelectorAll('button[aria-pressed]')].map((button) => ({
    label: (button.innerText || '').trim(),
    pressed: button.getAttribute('aria-pressed')
  }));
})()`)
const emailChip = chipState.find((chip) => chip.label === '工作邮件')
const mixedChip = chipState.find((chip) => chip.label === '混合')
check(
  emailChip?.pressed === 'false' && mixedChip?.pressed === 'true',
  'typing a request clears the scenario pin',
  JSON.stringify(chipState)
)
await setAdjustInput('')
await clickChip('旅行随笔')
await clickText('按这些条件重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the adjusted batch starts'
)
await waitFor(settledRows(3), 'the pinned scenario batch settles')
const pinned = await readRows()
check(
  pinned.every((row) => row.chips.includes('旅行随笔')),
  'a pinned scenario fills every row with that scenario',
  JSON.stringify(pinned.map((row) => row.chips))
)
check(
  (await evaluate<boolean>(
    `[...document.querySelectorAll('main header button')].some((button) => (button.innerText || '').trim() === '上一批')`
  )) === false,
  'a changed refinement does not version the old brief'
)
check(
  (await evaluate<string>(`document.querySelector('main')?.innerText ?? ''`)).includes(
    '本轮条件 · 旅行随笔'
  ),
  'the active refinement stays visible outside the expanded basis'
)
const pinnedRequest = await mockJson<MockRequest>('/last')
check(
  (pinnedRequest.prompt.match(/Scenario: Travel notes/gu) ?? []).length === 3,
  'the pinned request uses the same scenario for all three rows'
)
check(
  !pinnedRequest.prompt.includes('Refinement request'),
  'a scenario pin never doubles as free text'
)

// 6b. A same-brief reroll under the pin versions again, and undo restores it.
await clickText('重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the pinned reroll starts'
)
await waitFor(settledRows(3), 'the pinned reroll settles')
check(
  (await evaluate<boolean>(
    `[...document.querySelectorAll('main header button')].some((button) => (button.innerText || '').trim() === '上一批')`
  )) === true,
  'a same-brief pinned reroll leaves 上一批'
)
await clickText('上一批')
await waitFor(
  `document.querySelectorAll('main ol > li')[0]?.innerText.includes(${JSON.stringify(
    pinned[0]?.title
  )})`,
  'undo restores the exact pinned batch'
)
check((await readRows())[0]?.title === pinned[0]?.title, 'undo restores the exact pinned batch')

// 7. A free-text request carries its own form; rows become general topics.
await clickText('调整')
await waitFor(
  `Boolean(document.querySelector('main section[aria-label="调整出题条件"]'))`,
  'the adjustment panel reopens'
)
await setAdjustInput('写一封邮件，说明项目延期')
await clickText('按这些条件重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the free-text batch starts'
)
await waitFor(settledRows(3), 'the free-text batch settles')
const freeText = await readRows()
check(
  freeText.every((row) => row.chips.includes('未选题材')),
  'a free-text request is not forced into a profile scenario',
  JSON.stringify(freeText.map((row) => row.chips))
)
check(
  (await evaluate<string>(`document.querySelector('main')?.innerText ?? ''`)).includes(
    '本轮条件 · 写一封邮件，说明项目延期'
  ),
  'the free-text refinement stays visible'
)
const freeRequest = await mockJson<MockRequest>('/last')
check(
  freeRequest.prompt.includes('写一封邮件，说明项目延期'),
  'the free-text request reaches the prompt verbatim'
)
check(
  freeRequest.prompt.includes('Scenario: none assigned; infer the form'),
  'the prompt lets the request carry its own form'
)
await clickText('生成依据')
await waitFor(`Boolean(document.querySelector('main dl'))`, 'the basis expands for the request')
check(
  (await evaluate<string>(`document.querySelector('main dl')?.innerText ?? ''`)).includes(
    '写一封邮件，说明项目延期'
  ),
  'the basis names the applied refinement'
)
await clickText('收起依据')
check(
  (await evaluate<boolean>(
    `[...document.querySelectorAll('main header button')].some((button) => (button.innerText || '').trim() === '上一批')`
  )) === false,
  'a free-text refinement does not version the old brief'
)

// 7b. Clear the refinement: the brief changes again, so still no undo.
await clickText('调整')
await waitFor(
  `Boolean(document.querySelector('main section[aria-label="调整出题条件"]'))`,
  'the adjustment panel opens to clear the request'
)
await setAdjustInput('')
await clickChip('混合')
await clickText('按这些条件重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the cleared-refinement batch starts'
)
await waitFor(settledRows(3), 'the cleared-refinement batch settles')
const cleared = await readRows()
check(
  cleared[0]?.chips.includes('日常记叙') &&
    cleared[1]?.chips.includes('工作邮件') &&
    cleared[2]?.chips.includes('旅行随笔'),
  'clearing the refinement returns to the default scenario spread',
  JSON.stringify(cleared.map((row) => row.chips))
)
check(
  (await evaluate<boolean>(
    `[...document.querySelectorAll('main header button')].some((button) => (button.innerText || '').trim() === '上一批')`
  )) === false,
  'clearing the refinement does not version either brief'
)

// 8. 换掉 replaces one row in place, same scenario and focus, never versioned.
const beforeOne = await readRows()
await clickRowButton(1, '换掉')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the single-row reroll starts'
)
await waitFor(settledRows(3), 'the single-row reroll settles')
const afterOne = await readRows()
check(afterOne[0]?.title === beforeOne[0]?.title, 'the first row is untouched by 换掉')
check(afterOne[2]?.title === beforeOne[2]?.title, 'the third row is untouched by 换掉')
check(afterOne[1]?.title !== beforeOne[1]?.title, 'the targeted row is replaced')
check(
  afterOne[1]?.chips.includes('工作邮件') &&
    afterOne[1]?.chips.some((chip) => chip.includes('语序')),
  '换掉 keeps the row scenario and focus',
  JSON.stringify(afterOne[1]?.chips)
)
check(
  (await evaluate<boolean>(
    `[...document.querySelectorAll('main header button')].some((button) => (button.innerText || '').trim() === '上一批')`
  )) === false,
  'single-row replacements are not versioned'
)
const oneRequest = await mockJson<MockRequest>('/last')
check(
  oneRequest.prompt.includes('Scenario: Work email') &&
    oneRequest.prompt.includes('Focus category: 语序 (1 journal entries)'),
  'the reroll-one prompt pins the row slot'
)

// 9. 重新生成 with cancel restores the batch unchanged.
await setMode('slow')
const slowRequests = (await mockJson<MockState>('/state')).requests
await clickText('重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the full reroll starts'
)
await waitForMockRequests(slowRequests + 1, 'the slow reroll reaches the provider')
check((await readRows()).length === 3, 'the old batch stays visible during 重新生成')
await waitFor(
  `(() => {
    const batch = document.querySelector('main section[aria-label="题目批次"]');
    return batch ? Number(getComputedStyle(batch).opacity) < 0.6 : false;
  })()`,
  'a replacement batch dims the old one'
)
await screenshot('topics-reroll-cancel')
await clickText('取消')
await waitFor(
  `document.querySelector('main')?.innerText.includes('已取消') && !document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'cancel restores the settled state'
)
const afterCancel = await readRows()
check(
  afterCancel.map((row) => row.title).join('|') === afterOne.map((row) => row.title).join('|'),
  'cancel leaves the batch unchanged'
)
const cancelSurface = await evaluate<{ text: string; dashed: boolean }>(`(() => {
  const main = document.querySelector('main');
  return {
    text: main?.innerText ?? '',
    dashed: [...document.querySelectorAll('main *')].some((element) =>
      getComputedStyle(element).borderStyle.split(' ').includes('dashed')
    )
  };
})()`)
check(cancelSurface.text.includes('已取消'), 'explicit cancel leaves a quiet 已取消 line')
check(
  !cancelSurface.dashed,
  'explicit cancel leaves no dashed dead-end box',
  JSON.stringify(cancelSurface)
)
await sleep(250)
const cancelledState = await mockJson<MockState>('/state')
check(
  cancelledState.aborted >= 1,
  'cancel aborts the provider request',
  String(cancelledState.aborted)
)
await setMode('normal')

// 10. Failure names the reason only and keeps the batch usable.
await setMode('fail')
await clickText('重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('服务出错（5xx）')`,
  'a provider failure names the reason'
)
const failureText = await evaluate<string>(`document.querySelector('main')?.innerText ?? ''`)
check(
  failureText.includes('重试') && failureText.includes('检查连接'),
  'failure offers 重试 / 检查连接'
)
check(!failureText.includes('sk-secret'), 'raw provider text stays out of the UI')
check((await readRows()).length === 3, 'failure keeps the current batch usable')
check(
  (await readRows()).every((row) => !row.useDisabled),
  'failure keeps 用这篇 available'
)
await screenshot('topics-failure')
await setMode('normal')

// 10b. A policy rejection (4xx) names the endpoint, not the model's answer.
await setMode('reject')
await clickText('重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('请求被拒绝（400）')`,
  'a policy rejection names the endpoint'
)
const rejectedText = await evaluate<string>(`document.querySelector('main')?.innerText ?? ''`)
check(
  rejectedText.includes('检查连接') && rejectedText.includes('端点拒绝了这个请求'),
  'rejection offers 检查连接 and explains the endpoint refused it'
)
check(!rejectedText.includes('返回内容不完整'), 'a rejection is not reported as invalid output')
await screenshot('topics-rejected')
await setMode('normal')
await clickText('重试')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'retry starts a new run'
)
await waitFor(settledRows(3), 'retry settles a new batch')
check(
  (await evaluate<boolean>(
    `[...document.querySelectorAll('main header button')].some((button) => (button.innerText || '').trim() === '上一批')`
  )) === true,
  'a successful retry is a reroll-all with undo'
)

// 11. A short batch renders as returned, never padded.
await setMode('short')
await clickText('重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the short batch starts'
)
await waitFor(settledRows(2), 'a two-candidate batch renders as returned')
const shortRows = await readRows()
check(shortRows.length === 2, 'a two-candidate batch is not padded', String(shortRows.length))
check(
  shortRows[0]?.title !== shortRows[1]?.title &&
    shortRows.every((row) => !/^\s*0\d/u.test(row.text)),
  'a short batch keeps returned row identity without decorative ordinals',
  JSON.stringify(shortRows.map((row) => row.title))
)
await setMode('normal')

// 12. 0 topics is the neutral dead end; the old batch stays below it.
await setMode('empty')
await clickText('重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('这次没有生成题目')`,
  '0 topics reaches the neutral dead end'
)
const emptyText = await evaluate<string>(`document.querySelector('main')?.innerText ?? ''`)
check(
  emptyText.includes('重试') && emptyText.includes('换一个'),
  'the dead end offers 重试 / 换一个'
)
check((await readRows()).length === 2, 'the dead end does not destroy the old batch')
await screenshot('topics-empty')
await setMode('normal')
await clickText('换一个')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  '换一个 starts a new run'
)
await waitFor(settledRows(3), '换一个 starts a fresh batch')

// 13. 用这篇 hands off without creating anything; only the visible batch is saved.
const handoffRow = (await readRows())[0]!
const documentCountBefore = await evaluate<number>(
  `window.sema.documents.list('p1').then((list) => list.length)`
)
await clickRowButton(0, '用这篇')
await waitFor(
  `document.querySelector('aside nav button[aria-current="page"]')?.getAttribute('aria-label')?.includes('写作')`,
  '用这篇 hands off to the writing surface'
)
await sleep(200)
const documentCountAfter = await evaluate<number>(
  `window.sema.documents.list('p1').then((list) => list.length)`
)
check(
  documentCountBefore === 3 && documentCountAfter === documentCountBefore,
  '用这篇 creates no document yet (#26 owns the create)',
  `${documentCountBefore} -> ${documentCountAfter}`
)
check(
  (await evaluate<TopicRunState['status'] | 'none'>(
    `window.sema.topics.state({ profileId: 'p1' }).then((run) => run?.status ?? 'none')`
  )) !== 'running',
  'leaving 选题 leaves no live run'
)

// 13b. The same panel opens prefilled: practice, the candidate title, the
// topic block, and an editable target. The starter never enters the body.
await waitFor(
  `Boolean(document.querySelector('[role="dialog"]'))`,
  '用这篇 opens the new-document panel'
)
const panel = await readPanel()
check(panel?.title === handoffRow.title, 'the panel prefills the candidate title', panel?.title)
check(
  panel?.pressed.includes('练习'),
  'the prefill sets the type to 练习',
  JSON.stringify(panel?.pressed)
)
check(
  panel?.topicText.includes(handoffRow.prompt) && panel?.topicText.includes(handoffRow.why),
  'the panel shows the topic prompt and why-line',
  panel?.topicText
)
check(
  !panel?.text.includes('model sentence'),
  'the example opening is absent from the handoff panel'
)
await screenshot('topics-handoff-panel')
await narrowShot('topics-new-document-panel-narrow', 620, 820)
await clickDialogButton('自定义')
await waitFor(
  `Boolean([...document.querySelectorAll('[role="dialog"] input')].find(
    (entry) => entry.getAttribute('aria-label') === '自定义字数'
  ))`,
  'the target is editable as a custom 20–2000 value'
)
await setPanelTitle('My market morning')
await setPanelTarget('150')
await waitFor(
  `([...document.querySelectorAll('[role="dialog"] input')].find(
    (entry) => entry.getAttribute('aria-label') === '自定义字数'
  )?.value ?? '') === '150'`,
  'the panel keeps the edited target'
)
const editedPanel = await readPanel()
check(editedPanel?.pressed.includes('练习'), 'the topic prefill is not a separate creation path')
const documentBeforeCreate = await evaluate<number>(
  `window.sema.documents.list('p1').then((list) => list.length)`
)
await clickDialogButton('开始写作')
await waitFor(
  `!document.querySelector('[role="dialog"]') &&
    document.querySelector('main h1')?.innerText === 'My market morning'`,
  '开始写作 creates the practice document and opens the studio'
)
const created =
  await evaluate<CreatedDocument>(`window.sema.documents.list('p1').then(async (list) => {
  const newest = list[0];
  const document = await window.sema.documents.get('p1', newest.id);
  return { count: list.length, newest, document };
})`)
check(
  created.count === documentBeforeCreate + 1,
  '开始写作 writes exactly one practice document',
  `${documentBeforeCreate} -> ${created.count}`
)
check(
  created.document.meta.kind === 'practice' &&
    created.document.meta.title === 'My market morning' &&
    created.document.meta.targetWords === 150 &&
    created.document.meta.unit === 'word',
  'the document stores the panel’s final title, target, and unit',
  JSON.stringify(created.document.meta)
)
check(
  created.document.meta.topic?.title === handoffRow.title &&
    created.document.meta.topic?.prompt === handoffRow.prompt &&
    created.document.meta.topic?.whyL1 === handoffRow.why &&
    typeof created.document.meta.topic?.generatedAt === 'string',
  'the topic block carries the candidate title, prompt, why, and generated-at',
  JSON.stringify(created.document.meta.topic)
)
check(
  created.document.meta.scenarioId === 'daily',
  'a preset scenario stays on document meta',
  String(created.document.meta.scenarioId)
)
check(
  JSON.stringify(created.document.working) ===
    JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
  'the TipTap body starts empty'
)
check(
  created.document.versions.length === 0 &&
    !JSON.stringify(created.document.working).includes('model sentence') &&
    !JSON.stringify(created.document.working).includes(created.document.meta.topic?.prompt ?? ''),
  'the prompt and example opening are metadata, never body content'
)
const studioText = (
  await evaluate<string>(
    `document.querySelector('main section[aria-label="写作正文"]')?.innerText ?? ''`
  )
).replace(/\u00a0/g, ' ')
check(
  studioText.includes('练习 · 日常记叙 · 最低 150 词'),
  'the kicker is 练习 · scenario · 最低 N 词',
  studioText.split('\n').slice(0, 3).join(' | ')
)
check(
  (await evaluate<string>(`document.querySelector('main header')?.innerText ?? ''`)).includes(
    'My market morning'
  ),
  'the docbar carries the practice document identity'
)
check(
  (await evaluate<string>(`document.querySelector('main header')?.innerText ?? ''`)).includes(
    '练习'
  ),
  'the docbar marks the practice kind'
)
const briefState = await evaluate<BriefSnapshot>(`(() => {
  const brief = document.querySelector('main section[aria-label="题目"]');
  const button = brief?.querySelector('button[aria-expanded]');
  return { expanded: button?.getAttribute('aria-expanded'), text: brief?.innerText ?? '' };
})()`)
check(
  briefState.expanded === 'true' && briefState.text.includes(handoffRow.prompt),
  'the 题目 block is expanded on creation',
  JSON.stringify(briefState)
)
const gateText = await evaluate<string>(`document.querySelector('main aside')?.innerText ?? ''`)
check(
  gateText.includes('先写满 150 个词再获取反馈。还差 150 个。'),
  'the inspector starts blocked with the target gate',
  gateText
)
check(
  await evaluate<boolean>(`(() => {
    const button = [...document.querySelectorAll('main header button')].find(
      (entry) => (entry.innerText || '').trim() === '检查错误'
    );
    return Boolean(button?.disabled);
  })()`),
  '检查错误 stays disabled until the target'
)
check(
  (await evaluate<string>(`document.querySelector('.doc-prose')?.innerText.trim() ?? ''`)) === '',
  'the writing surface itself is empty'
)
await screenshot('topics-handoff-studio')

// 13c. The IPC is idempotent end to end: the same topic key with another title
// and target returns the original document and writes no second file.
const duplicate = await evaluate<DuplicateDocument>(`(() => {
  const document = ${JSON.stringify(created.document)};
  const topic = document.meta.topic;
  return window.sema.documents.openOrCreateFromTopic('p1', {
    title: 'A duplicate title',
    targetWords: 300,
    generatedAt: topic.generatedAt,
    candidate: {
      key: topic.key,
      title: topic.title,
      prompt: topic.prompt,
      whyL1: topic.whyL1,
      ...(document.meta.scenarioId ? { scenarioId: document.meta.scenarioId } : {}),
      ...(topic.scenarioLabel ? { scenarioLabel: topic.scenarioLabel } : {}),
      ...(topic.focusCategory ? { focusCategory: topic.focusCategory } : {}),
      ...(topic.starter ? { starter: topic.starter } : {}),
      targetWords: document.meta.targetWords,
      unit: document.meta.unit
    }
  }).then((next) => ({
    id: next.id,
    title: next.meta.title,
    targetWords: next.meta.targetWords
  }));
})()`)
const duplicateCount = await evaluate<number>(
  `window.sema.documents.list('p1').then((list) => list.length)`
)
check(
  duplicate.id === created.document.id &&
    duplicate.title === 'My market morning' &&
    duplicate.targetWords === 150,
  'choosing the same topic again returns the existing document unchanged',
  JSON.stringify(duplicate)
)
check(
  duplicateCount === created.count,
  'choosing the same topic again never duplicates',
  `${created.count} -> ${duplicateCount}`
)

// 13d. Reopening the started document collapses the brief; the body stays empty.
await nav('错题本')
await waitFor(
  `document.querySelector('main header')?.innerText.includes('错题本')`,
  'the started document is left behind'
)
await nav('写作')
await waitFor(
  `document.querySelector('main h1')?.innerText === 'My market morning'`,
  'the started document reopens'
)
const reopenedBrief = await evaluate<BriefSnapshot>(`(() => {
  const brief = document.querySelector('main section[aria-label="题目"]');
  const button = brief?.querySelector('button[aria-expanded]');
  return { expanded: button?.getAttribute('aria-expanded'), text: brief?.innerText ?? '' };
})()`)
check(
  reopenedBrief.expanded === 'false' && !reopenedBrief.text.includes(handoffRow.prompt),
  'the 题目 block is collapsed when reopening a started document',
  JSON.stringify(reopenedBrief)
)
check(
  (await evaluate<string>(`document.querySelector('.doc-prose')?.innerText.trim() ?? ''`)) === '',
  'reopening keeps the body empty, so the count still excludes the prompt'
)
await screenshot('topics-handoff-reopen')

// 13e. Returning to 选题 keeps the batch across the handoff: the candidate
// started through 用这篇 shows 已开始 · N 词 / 继续写 and opens that document.
await nav('选题')
await waitFor(
  `(() => {
    const main = document.querySelector('main');
    if (!main) return false;
    const busy = main.innerText.includes('正在生成题目…') || main.innerText.includes('Generating a topic…') ||
      main.innerText.includes('正在保存题目…') || main.innerText.includes('Saving topics…');
    return !busy && main.querySelectorAll('ol > li').length === 3;
  })()`,
  'returning from the handoff keeps the settled batch'
)
const returnedRows = await readRows()
const startedIndex = returnedRows.findIndex((row) => row.title === handoffRow.title)
check(
  startedIndex >= 0,
  'the handed-off candidate is still in the returned batch',
  returnedRows.map((row) => row.title).join(' | ')
)
check(
  returnedRows[startedIndex]?.text.includes('已开始 · 0 词'),
  'the started row shows 已开始 · N 词 from the real handoff',
  returnedRows[startedIndex]?.text
)
check(
  returnedRows[startedIndex]?.buttons.includes('继续写'),
  'the started row offers 继续写',
  JSON.stringify(returnedRows[startedIndex]?.buttons)
)
const beforeContinue = await evaluate<number>(
  `window.sema.documents.list('p1').then((list) => list.length)`
)
await clickRowButton(startedIndex, '继续写')
await waitFor(
  `document.querySelector('main h1')?.innerText === 'My market morning'`,
  '继续写 opens the document created by 用这篇'
)
check(
  (await evaluate<number>(`window.sema.documents.list('p1').then((list) => list.length)`)) ===
    beforeContinue,
  '继续写 never duplicates the started topic',
  String(beforeContinue)
)
await screenshot('topics-started-row')

// 14. Navigation no longer cancels a generation. The run settles under its
// original profile, the batch is persisted, and a polite off-surface notice
// offers a View action back to 选题.
await setMode('normal')
await nav('选题')
await waitFor(settledRows(3), 'returning shows the retained batch without a new run')
const retainedRequests = (await mockJson<MockState>('/state')).requests
await sleep(250)
check(
  (await mockJson<MockState>('/state')).requests === retainedRequests,
  'returning to 选题 does not auto-start another batch',
  String(retainedRequests)
)
const previousTitle = (await readRows())[0]?.title
const offSurfaceRequests = (await mockJson<MockState>('/state')).requests
await clickText('重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the reroll to leave behind starts'
)
await waitForMockRequests(offSurfaceRequests + 1, 'the off-surface reroll reaches the provider')
await nav('错题本')
const liveStatus = await evaluate<TopicRunState['status'] | 'none'>(
  `window.sema.topics.state({ profileId: 'p1' }).then((run) => run?.status ?? 'none')`
)
check(liveStatus === 'running', 'navigating away leaves the topic run running', liveStatus)
await waitFor(
  `document.querySelector('main header')?.innerText.includes('错题本')`,
  'leaving opens the journal'
)
await waitFor(
  `(() => {
    const notice = [...document.querySelectorAll('[role="status"]')].find((entry) =>
      (entry.innerText || '').includes('选题已生成')
    );
    return Boolean(notice && [...(notice?.querySelectorAll('button') ?? [])].some(
      (button) => (button.innerText || '').trim() === '查看选题'
    ));
  })()`,
  'an off-surface completion notice appears with a View action',
  10_000
)
const notice = await readRunNotice('选题已生成')
check(
  notice?.text.includes('新一批题目已经保存'),
  'the notice says the new batch was saved',
  notice?.text
)
check(
  notice?.buttons.includes('查看选题'),
  'the notice offers 查看选题',
  JSON.stringify(notice?.buttons)
)
const persisted = await evaluate<{ count: number; first: string }>(
  `window.sema.topics.surface({ profileId: 'p1' }).then((surface) => ({
    count: surface?.batch?.candidates?.length ?? 0,
    first: surface?.batch?.candidates?.[0]?.title ?? ''
  }))`
)
check(persisted.count === 3, 'the off-surface batch was persisted', JSON.stringify(persisted))
check(
  persisted.first !== previousTitle,
  'the persisted batch is the new generation, not the old one',
  `${previousTitle} -> ${persisted.first}`
)
const settledStatus = await evaluate<TopicRunState['status'] | 'none'>(
  `window.sema.topics.state({ profileId: 'p1' }).then((run) => run?.status ?? 'none')`
)
check(settledStatus === 'settled', 'the run settled instead of being cancelled', settledStatus)
check(await clickNoticeAction('查看选题'), 'the notice View action is clickable')
await waitFor(
  `document.querySelector('main header')?.innerText.includes('选题')`,
  'the View action returns to 选题'
)
await waitFor(settledRows(3), 'the settled batch is shown on return')
check(
  (await readRows())[0]?.title === persisted.first,
  'the surface shows the persisted off-surface batch'
)
check(
  !(await evaluate<string>(`document.querySelector('body')?.innerText ?? ''`)).includes(
    '选题已生成'
  ),
  'the notice is cleared after View'
)
const afterNoticeRequests = (await mockJson<MockState>('/state')).requests
await sleep(250)
check(
  (await mockJson<MockState>('/state')).requests === afterNoticeRequests,
  'viewing the notice starts no replacement batch',
  String(afterNoticeRequests)
)

// 15. Empty journal + English chrome: still three, no focus chip, general topics.
await evaluate(`document.querySelector('aside button[aria-haspopup="dialog"]').click()`)
await waitFor(`Boolean(document.querySelector('aside [role="dialog"]'))`, 'profile popover opens')
await evaluate(`(() => {
  const button = [...document.querySelectorAll('aside [role="dialog"] button')].find((entry) =>
    (entry.innerText || '').includes('Empty')
  );
  button?.click();
  return Boolean(button);
})()`)
await waitFor(
  `document.documentElement.lang === 'en'`,
  'the empty-journal profile switches the chrome to English'
)
const emptyProfileRequests = (await mockJson<MockState>('/state')).requests
await nav('Topics')
await waitFor(
  `document.querySelector('main')?.innerText.includes('Generate a topic batch')`,
  'the empty-journal profile also waits for Generate'
)
check(
  (await mockJson<MockState>('/state')).requests === emptyProfileRequests,
  'switching to an uncached profile does not auto-generate'
)
await clickText('Generate')
await waitFor(settledRows(3), 'the empty-journal batch settles')
const emptyJournal = await readRows()
check(emptyJournal.length === 3, 'an empty journal still yields three candidates')
check(
  emptyJournal.every((row) => row.chips.length === 1 && row.chips[0] === 'No scenario'),
  'no scenarios selected renders 未选题材, and no focus chip',
  JSON.stringify(emptyJournal.map((row) => row.chips))
)
check(
  emptyJournal.every((row) => row.titleLang === 'en' && row.whyLang === 'ja'),
  'prompts stay in the target language and why lines in the Japanese L1',
  JSON.stringify(emptyJournal.map((row) => [row.titleLang, row.whyLang]))
)
check(
  emptyJournal.every((row) => row.target === 'A2 recommendation · 50 words'),
  'A2 picks the 50-word recommendation'
)
const emptyHeader = await evaluate<string>(`document.querySelector('main header')?.innerText ?? ''`)
check(
  emptyHeader.includes('Topics'),
  'chrome follows the English UI language',
  emptyHeader.split('\n')[0]
)
await clickText('Show basis')
await waitFor(`Boolean(document.querySelector('main dl'))`, 'the English basis expands')
const emptyBasis = await evaluate<string>(`document.querySelector('main dl')?.innerText ?? ''`)
check(
  emptyBasis.includes('No mistakes yet · using level and scenarios'),
  'an empty journal basis says so'
)
check(emptyBasis.includes('The text you are writing'), 'the English basis names the unread draft')
check(emptyBasis.includes('American English'), 'an unset variety shows the language default')
const emptyRequest = await mockJson<MockRequest>('/last')
check(
  emptyRequest.prompt.includes('the journal is empty') && !emptyRequest.prompt.includes('时态'),
  'an empty journal sends no category claims'
)
check(
  `${emptyRequest.system}\n${emptyRequest.prompt}`.includes('American English'),
  'an unset variety uses the language default in the prompt'
)
await screenshot('topics-empty-journal-en')

// 16. Cancelling the first generation leaves a way back, not a dead end. 小周
// has no saved batch, so this run is the only batch and cancel has nothing to
// restore.
const deadEndBase = (await mockJson<MockState>('/state')).requests
await setMode('slow')
await evaluate(`document.querySelector('aside button[aria-haspopup="dialog"]').click()`)
await waitFor(
  `Boolean(document.querySelector('aside [role="dialog"]'))`,
  'the profile popover opens for the dead-end check'
)
await evaluate(`(() => {
  const button = [...document.querySelectorAll('aside [role="dialog"] button')].find((entry) =>
    (entry.innerText || '').includes('小周')
  );
  button?.click();
  return Boolean(button);
})()`)
await waitFor(
  `document.querySelector('main')?.innerText.includes('生成一批题目')`,
  'the uncached profile waits for Generate'
)
await clickText('生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the first generation runs with no cached batch'
)
await waitForMockRequests(deadEndBase + 1, 'the dead-end run reaches the provider')
await clickText('取消')
await waitFor(
  `document.querySelector('main')?.innerText.includes('已取消') &&
    !document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'cancel settles the first generation'
)
check((await readRows()).length === 0, 'no batch exists after cancelling the first generation')
const deadEndText = await evaluate<string>(`document.querySelector('main')?.innerText ?? ''`)
check(deadEndText.includes('重试'), 'the cancelled dead end still offers 重试')
await screenshot('topics-cancel-deadend')
await setMode('normal')
await clickText('重试')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  '重试 restarts generation from the cancelled dead end'
)
await waitFor(settledRows(3), 'the restarted batch settles')
check((await readRows()).length === 3, 'the dead end is escapable without leaving 选题')

// 17. Regenerate then Previous batch: the restored batch is what the restart
// replay must show.
const restoredTitle = (await readRows())[0]!.title
await clickText('重新生成')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the restart-replay regeneration starts'
)
await waitFor(
  `(() => {
    const head = document.querySelector('main ol > li')?.innerText || '';
    return !document.querySelector('main')?.innerText.includes('正在生成题目…') &&
      head.length > 0 && !head.includes(${JSON.stringify(restoredTitle)});
  })()`,
  'the restart-replay regeneration settles a different batch'
)
await clickText('上一批')
await waitFor(
  `document.querySelector('main ol > li')?.innerText.includes(${JSON.stringify(restoredTitle)})`,
  'undo restores the batch that should reopen after restart'
)

// 18. Replace one row after undo: the merged visible batch is the one saved.
const replacedRowTitle = (await readRows())[1]!.title
await clickRowButton(1, '换掉')
await waitFor(
  `document.querySelector('main')?.innerText.includes('正在生成题目…')`,
  'the restart-replay row replacement starts'
)
await waitFor(
  `(() => {
    const rows = [...document.querySelectorAll('main ol > li')];
    const main = document.querySelector('main');
    return !main?.innerText.includes('正在生成题目…') && rows.length === 3 &&
      !rows[1]?.innerText.includes(${JSON.stringify(replacedRowTitle)});
  })()`,
  'the merged batch keeps three rows and replaces only the saved row'
)

console.log(`\nScreenshots: ${outDir}`)
if (failures.length > 0) {
  console.log(`\n${failures.length} failure(s): ${failures.join(' | ')}`)
  process.exitCode = 1
} else {
  console.log('\nAll topics smoke checks passed.')
}
ws.close()
