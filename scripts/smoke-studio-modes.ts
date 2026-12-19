import { createServer } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Real Electron/CDP smoke for the writing-page workspace switch.
 *
 * Expects a seeded profile (`scripts/smoke-seed.ts`) and the app running with
 * CDP. The seeded `A Late Latte` draft already has saved correctness reports
 * and no improvement, which covers both saved-result and no-result switching.
 * A fresh draft at the end covers an empty correctness workspace.
 *
 * It checks:
 *   - 目标水平示范 with no saved result stays selected and shows its empty panel;
 *   - clicking the same empty mode again keeps that panel and makes no call;
 *   - 检查错误 from that panel opens the saved report, not Writing;
 *   - 写作 remembers the report and clicking the mode again reopens it;
 *   - a saved improvement reopens the same way after 写作 (the reported bug);
 *   - an optional re-run reason reaches the prompt, is stored on the version,
 *     and is shown as one quiet line under the pane header;
 *   - 自己写一遍 hides the exemplar while writing, pins it on peek, matches
 *     the attempt's paragraph gap to the exemplar, compares the attempt with
 *     the exemplar, and gets one opt-in verdict plus L1 note;
 *   - editing a tall attempt keeps the writing column's scroll position, and
 *     plain Enter starts a new attempt paragraph;
 *   - the attempt survives navigation and exit in renderer session state, but
 *     writes no document version, working draft, or journal event;
 *   - a short 100-to-38 word improvement fails as unusable and writes no version;
 *   - a fresh draft's empty 检查错误 workspace stays selected instead of Writing;
 *   - no tab click ever starts a model call.
 *
 * Usage:
 *   SEMA_USER_DATA=<dir> CDP=http://127.0.0.1:9342 \
 *     node scripts/smoke-studio-modes.ts
 */
interface CdpTarget {
  type: string
  webSocketDebuggerUrl: string
}

interface CdpMessage {
  id?: number
  error?: { message?: string }
  result?: CdpResult
}

interface CdpResult {
  exceptionDetails?: { text?: string; exception?: { description?: string } }
  result?: { value?: unknown }
  data?: string
}

const endpoint = process.env.CDP ?? 'http://127.0.0.1:9342'
const mockPort = Number(process.env.SEMA_FEEDBACK_MOCK_PORT ?? 11435)
const outDir =
  process.env.SEMA_SMOKE_SHOTS ??
  process.env.SHOT_DIR ??
  join(tmpdir(), 'sema-smoke', 'studio-modes-shots')
await mkdir(outDir, { recursive: true })

let correctnessCalls = 0
let improvementCalls = 0
let shadowCalls = 0
/** The last improvement request body, for the re-run reason assertion. */
let lastImprovementBody = ''
/** The last judgement request body, for the attempt-reaches-main assertion. */
let lastShadowBody = ''
/** Delay the next response so the live-run lock is observable. */
let feedbackDelayMs = 0
/** The next improvement returns a short, invalid model to exercise the guard. */
let shortImprovement = false

const correctnessOutput = JSON.stringify({
  issues: [
    {
      quote: 'word',
      occurrence: 1,
      category: '用词',
      suggestedFix: 'term',
      explanationL1: '这里换一个更具体的词。'
    }
  ],
  summaryL1: '整体清楚。',
  estimatedLevel: 'B1'
})
const fullDraftWords = Array.from({ length: 100 }, (_, index) =>
  index % 7 === 0 ? 'walked' : index % 5 === 0 ? 'morning' : 'word'
)
const improvementParagraphs = [
  fullDraftWords.slice(0, 50).join(' '),
  fullDraftWords.slice(50).join(' ')
]
const improvementOutput = JSON.stringify({
  improvedText: improvementParagraphs.join('\n\n'),
  notesL1: ['第一条教学提示。', '第二条教学提示。', '第三条教学提示。']
})
const shortImprovementOutput = JSON.stringify({
  improvedText: Array.from({ length: 38 }, () => 'short').join(' '),
  notesL1: ['第一条教学提示。', '第二条教学提示。', '第三条教学提示。']
})
const shadowJudgementOutput = JSON.stringify({
  verdict: 'closeToGoal',
  noteL1: '意思保住了，搭配还可以再稳一点。'
})

const feedbackServer = createServer((request, response) => {
  if (request.method === 'GET' && (request.url ?? '').endsWith('/models')) {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ data: [{ id: 'mock-model', object: 'model' }] }))
    return
  }
  if (request.method !== 'POST' || !(request.url ?? '').endsWith('/chat/completions')) {
    response.writeHead(404, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ error: { message: 'not found' } }))
    return
  }

  const chunks: Buffer[] = []
  request.on('data', (chunk: Buffer) => chunks.push(chunk))
  request.on('end', () => {
    void (async () => {
      const body = Buffer.concat(chunks).toString('utf8')
      const shadowJudge = body.includes('"verdict"')
      const improved = !shadowJudge && body.includes('improvedText')
      if (shadowJudge) {
        shadowCalls += 1
        lastShadowBody = body
      } else if (improved) {
        improvementCalls += 1
        lastImprovementBody = body
      } else correctnessCalls += 1
      const improvement = improved
      const short = improvement && shortImprovement
      if (short) shortImprovement = false
      const output = shadowJudge
        ? shadowJudgementOutput
        : improvement
          ? short
            ? shortImprovementOutput
            : improvementOutput
          : correctnessOutput
      if (feedbackDelayMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, feedbackDelayMs))
      }
      if (response.writableEnded || response.destroyed) return

      response.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive'
      })
      const send = (delta: Record<string, unknown>, finishReason: string | null = null): void => {
        response.write(
          `data: ${JSON.stringify({
            id: shadowJudge
              ? 'chatcmpl-shadow'
              : improvement
                ? 'chatcmpl-improvement'
                : 'chatcmpl-correctness',
            object: 'chat.completion.chunk',
            created: 0,
            model: 'mock-model',
            choices: [{ index: 0, delta, finish_reason: finishReason }]
          })}\n\n`
        )
      }
      send({ role: 'assistant' })
      for (let index = 0; index < output.length; index += 16) {
        send({ content: output.slice(index, index + 16) })
      }
      send({}, 'stop')
      response.write('data: [DONE]\n\n')
      response.end()
    })()
  })
})
await new Promise<void>((resolve, reject) => {
  feedbackServer.once('error', reject)
  feedbackServer.listen(mockPort, '127.0.0.1', resolve)
})
feedbackServer.unref()

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Poll an in-process mock counter. A page control can appear when a run starts
 * before its HTTP request reaches this script's mock, so the driver waits on
 * the mock itself rather than on renderer state.
 */
async function waitForMock(predicate: () => boolean, timeoutMs = 10_000): Promise<boolean> {
  const started = Date.now()
  for (;;) {
    if (predicate()) return true
    if (Date.now() - started > timeoutMs) return false
    await sleep(25)
  }
}

const failures: string[] = []

function check(condition: boolean | undefined, label: string, detail = ''): void {
  if (condition) console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`)
  else {
    failures.push(label)
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

const timeout = setTimeout(() => {
  console.error('smoke timed out')
  process.exit(1)
}, 180_000)
timeout.unref()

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
const pending = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (error: Error) => void }
>()
ws.addEventListener('message', (event: MessageEvent<string>) => {
  const message = JSON.parse(event.data) as CdpMessage
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)!
    pending.delete(message.id)
    if (message.error) reject(new Error(message.error.message))
    else resolve(message.result)
  }
})

function send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  nextId += 1
  const id = nextId
  return new Promise<unknown>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  }) as Promise<T>
}

async function evaluate<T = unknown>(expression: string): Promise<T> {
  const result = await send<CdpResult>('Runtime.evaluate', {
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

async function waitFor(expression: string, label: string, timeoutMs = 15_000): Promise<boolean> {
  const started = Date.now()
  for (;;) {
    try {
      if (await evaluate(expression)) return true
    } catch {
      // The page may still be booting.
    }
    if (Date.now() - started > timeoutMs) {
      check(false, label, `timed out after ${timeoutMs}ms`)
      return false
    }
    await sleep(100)
  }
}

async function screenshot(name: string): Promise<void> {
  const result = await send<CdpResult>('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(outDir, `${name}.png`), Buffer.from(result.data ?? '', 'base64'))
}

async function clickMode(mode: 'writing' | 'correctness' | 'improvement'): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const button = document.querySelector('main header button[data-mode="${mode}"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
}

async function modePressed(mode: 'writing' | 'correctness' | 'improvement'): Promise<boolean> {
  return evaluate<boolean>(
    `document.querySelector('main header button[data-mode="${mode}"]')?.getAttribute('aria-pressed') === 'true'`
  )
}

async function emptyPanel(mode: 'correctness' | 'improvement'): Promise<boolean> {
  return evaluate<boolean>(`Boolean(document.querySelector('main [data-review-empty="${mode}"]'))`)
}

async function clickEmptyPanelAction(): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const button = document.querySelector('main [data-review-empty] button');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
}

async function clickPrimaryAction(): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const button = document.querySelector('main [data-primary-action]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
}

async function reasonStripOpen(): Promise<boolean> {
  return evaluate<boolean>(`Boolean(document.querySelector('input[name="improvement-reason"]'))`)
}

/** Set the controlled input through React's native setter, then fire input. */
async function typeReason(text: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const input = document.querySelector('input[name="improvement-reason"]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!setter) return false;
    setter.call(input, ${JSON.stringify(text)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
}

async function confirmReason(): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const form = document.querySelector('input[name="improvement-reason"]')?.closest('form');
    const button = form?.querySelector('button[type="submit"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
}

async function clickShadow(action: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const button = document.querySelector('main [data-shadow-${action}]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
}

async function openSettings(): Promise<boolean> {
  const opened = await evaluate<boolean>(`(() => {
    const trigger = document.querySelector('aside [aria-haspopup="dialog"]');
    if (!trigger) return false;
    trigger.click();
    return true;
  })()`)
  if (!opened) return false
  if (
    !(await waitFor(
      `[...document.querySelectorAll('button')].some(
        (button) => (button.innerText || '').trim() === '设置…'
      )`,
      'the profile menu carries Settings'
    ))
  ) {
    return false
  }
  return evaluate<boolean>(`(() => {
    const button = [...document.querySelectorAll('button')].find(
      (entry) => (entry.innerText || '').trim() === '设置…'
    );
    if (!button) return false;
    button.click();
    return true;
  })()`)
}

/** A real Tab press, so the app's modality tracker sees keyboard input. */
async function pressTab(): Promise<void> {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9
  })
}

/** A real click at the element's center; `.click()` never sets pointer modality. */
async function mouseClickElement(selector: string): Promise<boolean> {
  const point = await evaluate<{ x: number; y: number } | null>(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return null;
    element.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`)
  if (!point) return false
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
  return true
}

/** Tab from the document top until the selector owns focus. */
async function tabFromTopTo(selector: string, attempts = 80): Promise<boolean> {
  await evaluate(`(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  })()`)
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await pressTab()
    if (
      await evaluate<boolean>(
        `document.activeElement === document.querySelector(${JSON.stringify(selector)})`
      )
    ) {
      return true
    }
  }
  return false
}

interface OutlineReport {
  focused: boolean
  style: string
  width: string
  color: string
}

async function outlineReport(selector: string): Promise<OutlineReport | null> {
  return evaluate<OutlineReport | null>(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      focused: document.activeElement === element,
      style: style.outlineStyle,
      width: style.outlineWidth,
      color: style.outlineColor
    };
  })()`)
}

/** The live --accent value, resolved through a probe so no literal duplicates it. */
async function accentColor(): Promise<string> {
  return evaluate<string>(`(() => {
    const probe = document.createElement('span');
    probe.style.outlineColor = 'var(--accent)';
    document.body.append(probe);
    const color = getComputedStyle(probe).outlineColor;
    probe.remove();
    return color;
  })()`)
}

/**
 * One text-entry control under both modalities: a real click paints no ring,
 * Tab paints the shared 2px accent ring, and the expected colour comes from
 * the live token rather than a hand-converted literal.
 */
async function assertFocusRing(selector: string, label: string): Promise<void> {
  const accent = await accentColor()
  check(await mouseClickElement(selector), `a real click lands in ${label}`)
  const pointer = await outlineReport(selector)
  check(
    pointer?.focused === true && pointer.style === 'none',
    `pointer focus leaves ${label} borderless`,
    JSON.stringify(pointer)
  )
  check(await tabFromTopTo(selector), `Tab reaches ${label}`)
  const keyboard = await outlineReport(selector)
  check(
    keyboard?.focused === true &&
      keyboard.style === 'solid' &&
      keyboard.width === '2px' &&
      keyboard.color === accent,
    `keyboard focus keeps the ink ring on ${label}`,
    JSON.stringify(keyboard)
  )
}

/** A real Enter press, so ProseMirror starts a new paragraph like a writer. */
async function pressEnter(): Promise<void> {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13
  })
}

/**
 * Append one new paragraph at the caret, for edits that continue the focused
 * attempt instead of replacing it.
 */
async function appendAttemptParagraph(line: string): Promise<boolean> {
  const ready = await evaluate<boolean>(`(() => {
    const editor = document.querySelector('main [data-shadow-writing] .tiptap');
    if (!editor || document.activeElement !== editor) return false;
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    return Boolean(range && editor.contains(range.commonAncestorContainer));
  })()`)
  if (!ready) return false
  await pressEnter()
  return evaluate<boolean>(`document.execCommand('insertText', false, ${JSON.stringify(line)})`)
}

/**
 * Replace the attempt prose editor's content. Each line is typed into the
 * paragraph editor, with a real Enter between lines so multi-paragraph
 * attempts become separate paragraphs rather than textarea line breaks.
 */
async function typeAttempt(text: string): Promise<boolean> {
  const ready = await evaluate<boolean>(`(() => {
    const editor = document.querySelector('main [data-shadow-writing] .tiptap');
    if (!editor) return false;
    editor.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection?.removeAllRanges();
    selection?.addRange(range);
    return true;
  })()`)
  if (!ready) return false
  const lines = text.split(/\r\n|\r|\n/u)
  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0) await pressEnter()
    const line = lines[index]!
    if (line.length === 0) continue
    const inserted = await evaluate<boolean>(
      `document.execCommand('insertText', false, ${JSON.stringify(line)})`
    )
    if (!inserted) return false
  }
  return true
}

async function shadowText(stage: 'writing' | 'compare'): Promise<string> {
  return evaluate<string>(
    `(document.querySelector('main [data-shadow-${stage}]')?.innerText || '')`
  )
}

interface ShadowColumn {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

async function shadowWritingColumn(): Promise<ShadowColumn | null> {
  return evaluate<ShadowColumn | null>(`(() => {
    const article = document.querySelector('main [data-shadow-writing] article');
    if (!article) return null;
    return {
      scrollTop: article.scrollTop,
      scrollHeight: article.scrollHeight,
      clientHeight: article.clientHeight
    };
  })()`)
}

async function failureVisible(): Promise<boolean> {
  return evaluate<boolean>(
    `(document.querySelector('main')?.innerText || '').includes('反馈内容不可用')`
  )
}

async function correctnessReportOpen(): Promise<boolean> {
  return evaluate<boolean>(
    `Boolean(document.querySelector('main .review-mark[data-issue-id]')) &&
     Boolean(document.querySelector('main aside'))`
  )
}

async function improvementReportOpen(): Promise<boolean> {
  return evaluate<boolean>(
    `Boolean(document.querySelector('main section[aria-label="目标水平示范（只读）"]')) &&
     (document.querySelector('main')?.innerText || '').includes('教学提示')`
  )
}

async function editorOpen(): Promise<boolean> {
  return evaluate<boolean>(`Boolean(document.querySelector('.tiptap'))`)
}

async function disabledModeTabs(): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const buttons = [...document.querySelectorAll('main header button[data-mode]')];
    return buttons.length === 3 && buttons.every((button) => button.disabled);
  })()`)
}

/** Save a long working draft into the seeded 'A Late Latte' document. */
if (!(await waitFor(`Boolean(document.querySelector('.tiptap'))`, 'writing editor mounts'))) {
  process.exit(1)
}
const seededDocumentId = await evaluate<string | null>(`(async () => {
  const documents = await window.sema.documents.list('p1');
  const seeded = documents.find((entry) => entry.meta.title === 'A Late Latte');
  if (!seeded) return null;
  const text = Array.from({ length: 100 }, () => 'word').join(' ');
  await window.sema.documents.saveWorking('p1', seeded.id, {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
  });
  return seeded.id;
})()`)
check(Boolean(seededDocumentId), 'the seeded document is available and long enough')
await send('Page.reload')
if (
  !(await waitFor(
    `Boolean(document.querySelector('.tiptap')) &&
     (document.querySelector('main')?.innerText || '').includes('A Late Latte')`,
    'the seeded document reopens after reload'
  ))
) {
  process.exit(1)
}

check(await modePressed('writing'), 'Writing is the initial workspace with a saved report')
check(correctnessCalls === 0 && improvementCalls === 0, 'no call is made on open')

// No-result switching on a document that has correctness reports only.
check(await clickMode('improvement'), 'the 目标水平示范 tab is clickable')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="improvement"]'))`,
    'the empty improvement panel opens'
  ),
  'a mode with no saved result shows its empty panel'
)
check(await modePressed('improvement'), 'the empty improvement workspace stays selected')
check(!(await modePressed('writing')), 'Writing is no longer the active workspace')
check(!(await editorOpen()), 'the empty improvement workspace does not show the live editor')
check(
  await evaluate<boolean>(
    `(document.querySelector('main [data-review-empty="improvement"]')?.innerText || '').includes('还没有目标水平示范')`
  ),
  'the empty panel explains which result is missing'
)
check(correctnessCalls === 0 && improvementCalls === 0, 'selecting a mode starts no model call')
await screenshot('studio-modes-improvement-empty')

check(await clickMode('improvement'), 'the selected empty mode tab is clickable again')
await sleep(150)
check(await emptyPanel('improvement'), 'clicking the same empty mode keeps its panel')

// Saved-result switching: correctness opens without a call.
check(await clickMode('correctness'), 'the 检查错误 tab is clickable from empty improvement')
check(
  await waitFor(
    `Boolean(document.querySelector('main .review-mark[data-issue-id]')) &&
     Boolean(document.querySelector('main aside'))`,
    'the saved correctness report opens'
  ),
  'switching to 检查错误 opens its saved report instead of Writing'
)
check(await modePressed('correctness'), 'the saved correctness report owns the workspace')
check(correctnessCalls === 0, 'opening the saved report makes no model call')
await screenshot('studio-modes-correctness-report')

check(await clickMode('improvement'), '目标水平示范 is clickable from the saved report')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="improvement"]'))`,
    'empty improvement opens from the saved report'
  ),
  'a mode with no saved result replaces the other mode’s report'
)
check(
  !(await correctnessReportOpen()),
  'the correctness report is not left floating under another mode'
)
check(correctnessCalls === 0 && improvementCalls === 0, 'mode switching itself starts no call')

// Returning to Writing remembers the report; clicking the mode reopens it.
check(await clickMode('correctness'), '检查错误 is clickable again')
check(
  await waitFor(
    `Boolean(document.querySelector('main .review-mark[data-issue-id]'))`,
    'the saved correctness report reopens'
  ),
  'a saved correctness report reopens from its tab'
)
check(await clickMode('writing'), '写作 is clickable from the saved report')
check(
  await waitFor(`Boolean(document.querySelector('.tiptap'))`, 'the live editor returns'),
  '写作 shows the editor'
)
check(await modePressed('writing'), 'Writing is active with the report remembered')
check(!(await correctnessReportOpen()), 'the report is closed in Writing')
check(await clickMode('correctness'), 'the remembered 检查错误 tab is clickable')
check(
  await waitFor(
    `Boolean(document.querySelector('main .review-mark[data-issue-id]'))`,
    'the remembered correctness report reopens'
  ),
  'clicking the remembered mode reopens its saved report'
)
check(await modePressed('correctness'), 'the reopened report owns the workspace')
check(correctnessCalls === 0, 'reopening from Writing makes no model call')

// Saved improvement: the exact reported path is 写作 followed by reopening the mode.
check(await clickMode('improvement'), '目标水平示范 is clickable from the correctness report')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="improvement"]'))`,
    'the empty improvement panel returns'
  ),
  'improvement still has no saved result'
)
feedbackDelayMs = 1200
check(await clickEmptyPanelAction(), 'the empty improvement panel starts the explicit generation')
check(
  await waitFor(
    `Boolean(document.querySelector('[data-readonly="true"][aria-busy="true"]'))`,
    'the live-run loading surface mounts',
    6000
  ),
  'the explicit generation opens the live-run surface'
)
check(await disabledModeTabs(), 'mode tabs are disabled while a run is live')
check(
  await waitFor(
    `Boolean(document.querySelector('main section[aria-label="目标水平示范（只读）"]'))`,
    'the improvement report settles',
    20_000
  ),
  'the improvement report opens after generation'
)
feedbackDelayMs = 0
check(improvementCalls === 1, 'one explicit generation made one improvement call')
check(correctnessCalls === 0, 'generation made no correctness call')
check(await modePressed('improvement'), 'the settled improvement owns the workspace')
check(
  await evaluate<boolean>(
    `[...document.querySelectorAll('main [data-primary-action]')].some(
      (button) => (button.innerText || '').trim() === '重新生成示范'
    )`
  ),
  'the improvement workspace offers another goal-level model after a saved improvement'
)
await screenshot('studio-modes-improvement-report')

check(await clickMode('writing'), '写作 is clickable from the saved improvement')
check(
  await waitFor(
    `Boolean(document.querySelector('.tiptap'))`,
    'the editor returns from improvement'
  ),
  '写作 returns to the editor'
)
check(await clickMode('improvement'), 'the remembered 目标水平示范 tab is clickable')
check(
  await waitFor(
    `Boolean(document.querySelector('main section[aria-label="目标水平示范（只读）"]'))`,
    'the remembered improvement reopens'
  ),
  'clicking the remembered improvement reopens its saved result'
)
check(await modePressed('improvement'), 'the reopened improvement owns the workspace')
check(
  correctnessCalls === 0 && improvementCalls === 1,
  'reopening the improvement makes no model call'
)
check(
  await improvementReportOpen(),
  'the reopened improvement shows its two columns and teaching notes'
)

// Re-run with a reason: the strip reveals, confirm calls, and the reason is
// stored and shown. The call itself stays one ordinary improvement call.
check(await clickPrimaryAction(), '重新生成示范 reveals the reason strip')
check(
  await waitFor(
    `Boolean(document.querySelector('input[name="improvement-reason"]'))`,
    'the reason strip opens'
  ),
  'the reason strip opens'
)
check(await reasonStripOpen(), 'the reason strip is inline in the pane header')
check(await typeReason('更正式一些'), 'the reason input accepts a line')
check(
  await waitFor(
    `(document.querySelector('input[name="improvement-reason"]')?.closest('form')?.innerText || '').includes('5 / 200')`,
    'the reason strip shows the cap readout'
  ),
  'the reason strip shows 5 / 200'
)
feedbackDelayMs = 1200
check(await confirmReason(), 'confirming the reason starts the improvement')
check(
  await waitFor(
    `Boolean(document.querySelector('[data-readonly="true"][aria-busy="true"]'))`,
    'the reason re-run opens the live-run surface',
    6000
  ),
  'the reason re-run shows the live-run loading state'
)
check(
  await waitFor(
    `Boolean(document.querySelector('main section[aria-label="目标水平示范（只读）"]'))`,
    'the reason re-run settles',
    20_000
  ),
  'the reason re-run opens a fresh improvement'
)
feedbackDelayMs = 0
check(lastImprovementBody.includes('更正式一些'), 'the re-run reason reaches the prompt')
const storedReason = await evaluate<string | null>(`(async () => {
  const document = await window.sema.documents.get('p1', ${JSON.stringify(seededDocumentId)});
  const improvementVersions = document.versions.filter((version) => version.mode === 'improvement');
  return improvementVersions.at(-1)?.improvement?.reason ?? null;
})()`)
check(storedReason === '更正式一些', 'the re-run reason is stored on the improvement version')
check(
  await evaluate<boolean>(
    `(document.querySelector('main')?.innerText || '').includes('再改原因：“更正式一些”')`
  ),
  'the pane shows the stored reason under the header'
)
check(improvementCalls === 2, 'the reason re-run made one more improvement call')

// 自己写一遍: the exemplar is hidden while writing, compare reuses the diff
// grammar, and the opt-in judgement returns a verdict plus one L1 note. The
// attempt never becomes a document version or changes the working draft.
const shadowBefore = await evaluate<{
  versions: number
  working: string
  journal: unknown
}>(`(async () => {
  const document = await window.sema.documents.get('p1', ${JSON.stringify(seededDocumentId)});
  const journal = await window.sema.journal.count({ profileId: 'p1' });
  return {
    versions: document.versions.length,
    working: document.working.content?.[0]?.content?.[0]?.text ?? '',
    journal
  };
})()`)
check(await clickShadow('entry'), '自己写一遍 enters the activity')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-shadow-writing]'))`,
    'the writing state opens'
  ),
  'the writing state opens'
)
const writingText = await shadowText('writing')
check(!writingText.includes('walked'), 'the exemplar is hidden while writing')
check(
  !writingText.includes('你的原文') && !writingText.includes('word word word'),
  'the original is hidden while writing'
)
check(writingText.includes('我的版本'), 'the scratch surface is 我的版本')
check(
  await evaluate<boolean>(`(document.querySelector('main')?.innerText || '').includes('教学提示')`),
  'the teaching notes stay open'
)
check(await typeAttempt('Last weekend I walk to a cafe.'), 'the attempt input accepts text')

// The attempt is borderless: a real click leaves no ring, Tab keeps the
// shared 2px accent ring.
await assertFocusRing('main [data-shadow-writing] .tiptap', 'the attempt')

check(await clickShadow('peek'), '看一眼示范 pins the exemplar')
check(
  await waitFor(
    `(document.querySelector('main [data-shadow-writing]')?.innerText || '').includes('walked')`,
    'the pinned exemplar appears'
  ),
  'the pinned exemplar appears as a second column'
)
check(
  await typeAttempt('Last weekend I walk to a cafe.\nI ordered a latte.'),
  'a two-paragraph attempt fills the writing column while the exemplar is pinned'
)
await sleep(150)
const paragraphGap = await evaluate<{
  attemptParagraphs: number
  exemplarParagraphs: number
  attemptMargin: number
  exemplarMargin: number
  attemptGap: number
  exemplarGap: number
} | null>(`(() => {
  const writing = document.querySelector('main [data-shadow-writing]');
  const attempt = writing?.querySelector('.tiptap');
  const exemplar = writing?.querySelector('article[aria-label="目标水平示范"] .review-prose');
  const attemptParagraphs = [...(attempt?.querySelectorAll(':scope > p') ?? [])];
  const exemplarParagraphs = [...(exemplar?.querySelectorAll(':scope > p') ?? [])];
  if (attemptParagraphs.length < 2 || exemplarParagraphs.length < 2) return null;
  const aFirst = attemptParagraphs[0].getBoundingClientRect();
  const aSecond = attemptParagraphs[1].getBoundingClientRect();
  const eFirst = exemplarParagraphs[0].getBoundingClientRect();
  const eSecond = exemplarParagraphs[1].getBoundingClientRect();
  return {
    attemptParagraphs: attemptParagraphs.length,
    exemplarParagraphs: exemplarParagraphs.length,
    attemptMargin: parseFloat(getComputedStyle(attemptParagraphs[1]).marginTop),
    exemplarMargin: parseFloat(getComputedStyle(exemplarParagraphs[1]).marginTop),
    attemptGap: aSecond.top - aFirst.bottom,
    exemplarGap: eSecond.top - eFirst.bottom
  };
})()`)
check(
  paragraphGap !== null &&
    paragraphGap.attemptParagraphs >= 2 &&
    paragraphGap.exemplarParagraphs >= 2 &&
    Math.abs(paragraphGap.attemptMargin - paragraphGap.exemplarMargin) <= 0.5 &&
    Math.abs(paragraphGap.attemptGap - paragraphGap.exemplarGap) <= 1,
  'the writing attempt keeps the exemplar paragraph gap while peek is pinned',
  JSON.stringify(paragraphGap)
)
await screenshot('studio-modes-shadow-peek')
check(await clickShadow('peek'), '收起示范 unpins the exemplar')

// A tall attempt scrolls the writing column like the document editor, and a
// further edit must not clamp that scroll: the old auto-resize effect shrank
// the textarea to measure it, which collapsed the column toward the top.
const tallAttempt = Array.from(
  { length: 40 },
  (_, index) => `Line ${index + 1} of my own attempt.`
).join('\n')
check(await typeAttempt(tallAttempt), 'a tall attempt fills the writing column')
await sleep(150)
const tallColumn = await shadowWritingColumn()
check(
  tallColumn !== null && tallColumn.scrollHeight > tallColumn.clientHeight,
  'the tall attempt makes the writing column scroll',
  JSON.stringify(tallColumn)
)
check(
  await evaluate<boolean>(`(() => {
    const article = document.querySelector('main [data-shadow-writing] article');
    if (!article) return false;
    article.scrollTop = article.scrollHeight;
    return true;
  })()`),
  'the writing column scrolls to its bottom'
)
await sleep(50)
const scrolledBefore = await shadowWritingColumn()
check(await appendAttemptParagraph('One more line.'), 'another edit reaches the tall attempt')
await sleep(150)
const scrolledAfter = await shadowWritingColumn()
check(
  scrolledBefore !== null &&
    scrolledAfter !== null &&
    scrolledAfter.scrollTop >= scrolledBefore.scrollTop - 4,
  'editing a tall attempt keeps the writing column scroll',
  `${scrolledBefore?.scrollTop} -> ${scrolledAfter?.scrollTop}`
)
check(await typeAttempt('Last weekend I walk to a cafe.'), 'the short attempt returns')

check(await clickShadow('finish'), '写完了 opens the compare')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-shadow-compare]'))`,
    'the compare opens'
  ),
  'the compare opens'
)
const compareText = await shadowText('compare')
check(
  compareText.includes('我的版本') &&
    compareText.includes('目标水平示范') &&
    !compareText.includes('你的原文'),
  'the compare shows the attempt and the exemplar'
)
check(compareText.includes('Last weekend I walk to a cafe.'), 'the attempt is the first column')
check(
  await evaluate<boolean>(
    `Boolean(document.querySelector('main [data-shadow-compare] .improve-removed')) &&
     Boolean(document.querySelector('main [data-shadow-compare] .improve-inserted'))`
  ),
  'the attempt and exemplar keep the green/grey grammar'
)
check(await clickShadow('judge'), '让模型点评我的版本 starts the judgement')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-shadow-judgement]'))`,
    'the judgement settles',
    20_000
  ),
  'the judgement card appears'
)
const judgedText = await evaluate<string>(
  `(document.querySelector('main [data-shadow-judgement]')?.innerText || '')`
)
check(
  judgedText.includes('模型点评') &&
    judgedText.includes('接近目标') &&
    judgedText.includes('意思保住了，搭配还可以再稳一点。'),
  'the judgement is a verdict chip plus one L1 note'
)
check(shadowCalls === 1, 'one opt-in judgement made one call')
check(lastShadowBody.includes('Last weekend I walk to a cafe.'), 'the attempt reaches the prompt')
const shadowAfter = await evaluate<{
  versions: number
  working: string
  journal: unknown
}>(`(async () => {
  const document = await window.sema.documents.get('p1', ${JSON.stringify(seededDocumentId)});
  const journal = await window.sema.journal.count({ profileId: 'p1' });
  return {
    versions: document.versions.length,
    working: document.working.content?.[0]?.content?.[0]?.text ?? '',
    journal
  };
})()`)
check(shadowAfter.versions === shadowBefore.versions, 'the activity wrote no document version')
check(shadowAfter.working === shadowBefore.working, 'the activity never touched the working draft')
check(
  JSON.stringify(shadowAfter.journal) === JSON.stringify(shadowBefore.journal),
  'the activity wrote no journal event'
)
await screenshot('studio-modes-shadow-compare')

check(await clickMode('writing'), '写作 is clickable from the shadow compare')
check(
  await waitFor(
    `Boolean(document.querySelector('.tiptap'))`,
    'the editor returns from the shadow compare'
  ),
  '写作 returns to the editor'
)
check(await clickMode('improvement'), '目标水平示范 reopens from Writing')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-shadow-compare]'))`,
    'the shadow compare is restored',
    10_000
  ),
  'the session restores the compare after navigation'
)
check(
  await evaluate<boolean>(
    `(document.querySelector('main [data-shadow-judgement]')?.innerText || '').includes('意思保住了')`
  ),
  'the judgement survives navigation in renderer session state'
)
// A cancelled judgement shows its own state and never leaves a half result.
feedbackDelayMs = 1500
check(await clickShadow('judge'), 'a second judgement starts')
// The page offers Cancel as soon as the run starts, but the judge request
// reaches the in-process mock independently. Wait for the mock's counter first
// so the cancel below provably follows the request it is meant to abort.
// feedbackDelayMs holds the response, not the record.
check(
  await waitForMock(() => shadowCalls === 2),
  'the second judgement request reaches the mock before cancel'
)
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-shadow-cancel]'))`,
    'the running judgement offers cancel'
  ),
  'the running judgement offers cancel'
)
check(await clickShadow('cancel'), '取消 stops the judgement')
check(
  await waitFor(
    `(document.querySelector('main [data-shadow-judge-card]')?.innerText || '').includes('已取消')`,
    'the cancelled state appears',
    10_000
  ),
  'the cancelled state appears'
)
feedbackDelayMs = 0
check(shadowCalls === 2, 'the cancelled judgement made the second call')
check(await clickShadow('exit'), '退出 returns to the normal pane')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-shadow-entry]')) &&
     !document.querySelector('main [data-shadow-compare]')`,
    'the normal pane returns'
  ),
  'the normal pane returns'
)
check(await clickShadow('entry'), '自己写一遍 re-enters with the latest attempt')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-shadow-writing]'))`,
    'the writing state reopens'
  ),
  'the writing state reopens'
)
check(
  await evaluate<boolean>(
    `(document.querySelector('main [data-shadow-writing] .tiptap')?.textContent || '') === 'Last weekend I walk to a cafe.'`
  ),
  'the latest attempt survives exit and re-entry'
)
check(await clickShadow('exit'), '退出 leaves the activity again')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-shadow-entry]'))`,
    'the normal pane returns again'
  ),
  'the normal pane returns again'
)

// The next explicit generation returns a short model. The validator must fail
// it before saving, so the saved improvement count does not change.
const improvementVersionsBefore = await evaluate<number>(`(async () => {
  const document = await window.sema.documents.get('p1', ${JSON.stringify(seededDocumentId)});
  return document.versions.filter((version) => version.mode === 'improvement').length;
})()`)
shortImprovement = true
feedbackDelayMs = 1200
check(await clickPrimaryAction(), '重新生成示范 opens the strip for the short case')
check(
  await waitFor(
    `Boolean(document.querySelector('input[name="improvement-reason"]'))`,
    'the reason strip reopens'
  ),
  'the short case can confirm with no reason'
)
check(await confirmReason(), 'confirming an empty reason starts the improvement')
check(
  await waitFor(
    `Boolean(document.querySelector('[data-readonly="true"][aria-busy="true"]'))`,
    'the short improvement opens the live-run surface',
    6000
  ),
  'the short improvement run shows the live-run loading state'
)
check(
  await waitFor(
    `(document.querySelector('main')?.innerText || '').includes('反馈内容不可用')`,
    'the short improvement fails as unusable',
    20_000
  ),
  'a 100-to-38 word improvement is rejected instead of stored'
)
check(await failureVisible(), 'the improvement failure shows its own notice')
feedbackDelayMs = 0
const improvementVersionsAfter = await evaluate<number>(`(async () => {
  const document = await window.sema.documents.get('p1', ${JSON.stringify(seededDocumentId)});
  return document.versions.filter((version) => version.mode === 'improvement').length;
})()`)
check(
  improvementVersionsAfter === improvementVersionsBefore,
  'the rejected short improvement wrote no version',
  `${improvementVersionsBefore} -> ${improvementVersionsAfter}`
)
check(improvementCalls === 3, 'the short-output case made one more improvement call')
shortImprovement = false

check(await clickMode('improvement'), 'the open improvement tab is clickable again')
check(await improvementReportOpen(), 'clicking the open improvement keeps its report')

check(await clickMode('correctness'), '检查错误 is clickable from the saved improvement')
check(
  await waitFor(
    `Boolean(document.querySelector('main .review-mark[data-issue-id]'))`,
    'the saved correctness report reopens from improvement'
  ),
  'saved results switch between modes without a new call'
)
check(
  improvementCalls === 3 && correctnessCalls === 0,
  'switching between saved results makes no call'
)

// A fresh draft has no saved correctness either; the empty panel must stay.
const freshTitle = `mode-switch-smoke-${Date.now()}`
check(
  await evaluate<boolean>(`(async () => {
    const draft = await window.sema.documents.create('p1', {
      title: ${JSON.stringify(freshTitle)},
      kind: 'free',
      targetWords: 20
    });
    const text = Array.from({ length: 100 }, () => 'word').join(' ');
    await window.sema.documents.saveWorking('p1', draft.id, {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
    });
    return true;
  })()`),
  'a fresh document with no saved results is created'
)
await send('Page.reload')
if (
  !(await waitFor(
    `Boolean(document.querySelector('.tiptap')) &&
     (document.querySelector('main')?.innerText || '').includes(${JSON.stringify(freshTitle)})`,
    'the fresh document opens after reload'
  ))
) {
  process.exit(1)
}

check(await clickMode('improvement'), '目标水平示范 is clickable on the fresh draft')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="improvement"]'))`,
    'the fresh draft’s empty improvement panel opens'
  ),
  'a fresh draft shows the empty improvement panel'
)
check(await clickMode('correctness'), '检查错误 is clickable from the fresh empty improvement')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="correctness"]'))`,
    'the empty correctness panel opens'
  ),
  'switching to 检查错误 with no result shows its own empty panel'
)
check(await modePressed('correctness'), 'the empty correctness workspace stays selected')
check(!(await modePressed('writing')), 'checks do not fall back to Writing')
check(!(await editorOpen()), 'the empty correctness workspace does not show the live editor')
check(
  await evaluate<boolean>(
    `(document.querySelector('main [data-review-empty="correctness"]')?.innerText || '').includes('还没有检查错误')`
  ),
  'the empty correctness panel explains the missing result'
)
check(correctnessCalls === 0 && improvementCalls === 3, 'the fresh-document switch makes no call')
await screenshot('studio-modes-correctness-empty')

check(await clickMode('writing'), '写作 is clickable from the empty correctness panel')
check(
  await waitFor(
    `Boolean(document.querySelector('.tiptap'))`,
    'the live editor returns from empty correctness'
  ),
  '写作 returns to the editor'
)
check(await clickMode('correctness'), 'the remembered 检查错误 tab is clickable again')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="correctness"]'))`,
    'the empty correctness panel reopens'
  ),
  'the remembered empty mode reopens after Writing'
)

// The pointer-originated mute is app-wide: a settings input keeps the same
// pointer/keyboard split as the attempt editor.
check(await openSettings(), 'Settings opens from the profile menu')
check(
  await waitFor(
    `Boolean(document.querySelector('[role="dialog"][aria-modal="true"] input[name="profile-name"]'))`,
    'the profile name input mounts'
  ),
  'the profile name input mounts'
)
await assertFocusRing('input[name="profile-name"]', 'the profile name input')
check(
  await evaluate<boolean>(`(() => {
    const button = document.querySelector(
      '[role="dialog"][aria-modal="true"] button[aria-label="关闭设置"]'
    );
    if (!button) return false;
    button.click();
    return true;
  })()`),
  'Settings closes from its close control'
)

await screenshot('studio-modes-final')
ws.close()
feedbackServer.close()
process.exitCode = failures.length > 0 ? 1 : 0
