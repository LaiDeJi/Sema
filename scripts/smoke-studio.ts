import { createServer } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const endpoint = process.env.CDP ?? 'http://127.0.0.1:9341'
const mockPort = Number(process.env.SEMA_FEEDBACK_MOCK_PORT ?? 11435)
const feedbackOutput = JSON.stringify({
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
const discussionOutput = JSON.stringify({ answerL1: '因为 last weekend 指过去的时间。' })
const cleanFeedbackOutput = JSON.stringify({
  issues: [],
  summaryL1: '没有发现需要改的地方。',
  estimatedLevel: 'B1'
})
/** The clean draft drops the prior issue's quote, so the revision infers it resolved. */
const cleanDraft = Array.from({ length: 100 }, (_, index) =>
  index % 6 === 0 ? 'walked' : index % 4 === 0 ? 'morning' : 'term'
).join(' ')
let feedbackCalls = 0
let discussionCalls = 0
let modelsCalls = 0
/** Set by the driver so the full-surface review loading state is observable. */
let feedbackDelayMs = 0
/** The next correctness response is clean, for the congrats stage. */
let zeroIssueFeedback = false
const feedbackServer = createServer((request, response) => {
  if (request.method === 'GET' && (request.url ?? '').endsWith('/models')) {
    modelsCalls += 1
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
      const discussion = body.includes("Learner's new question")
      if (discussion) discussionCalls += 1
      else feedbackCalls += 1
      const output = discussion
        ? discussionOutput
        : zeroIssueFeedback
          ? cleanFeedbackOutput
          : feedbackOutput
      const delay = discussion ? 0 : feedbackDelayMs
      if (delay > 0) await new Promise<void>((resolve) => setTimeout(resolve, delay))
      if (response.writableEnded || response.destroyed) return

      response.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive'
      })
      const send = (delta: Record<string, unknown>, finishReason: string | null = null): void => {
        response.write(
          `data: ${JSON.stringify({
            id: discussion ? 'chatcmpl-discussion' : 'chatcmpl-feedback',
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
// A failed CDP connection must not leave the smoke process alive.
feedbackServer.unref()
const outDir =
  process.env.SEMA_SMOKE_SHOTS ??
  process.env.SHOT_DIR ??
  join(tmpdir(), 'sema-smoke', 'studio-shots')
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

interface CdpTarget {
  type: string
  webSocketDebuggerUrl: string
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

interface CdpMessage {
  id?: number
  error?: { message?: string }
  result?: unknown
}

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
}

interface EvaluateResponse {
  exceptionDetails?: { text?: string; exception?: { description?: string } }
  result?: { value?: unknown }
}

interface ScreenshotResponse {
  data: string
}

const target = await listTargets()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise<Event>((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})

let nextId = 1
const pending = new Map<number, PendingCall>()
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
  const result = await send<EvaluateResponse>('Runtime.evaluate', {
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
    await sleep(100)
  }
}

/**
 * The reserved scrollbar strip, in CSS pixels. `forceOverflow` appends a tall
 * child first so a bounded menu can be measured even when its current content
 * is short; the spacer is removed before returning.
 */
async function scrollbarStripWidth(
  expression: string,
  forceOverflow = false
): Promise<number | null> {
  return evaluate<number | null>(`(() => {
    const element = ${expression};
    if (!element) return null;
    let spacer = null;
    if (${forceOverflow}) {
      spacer = document.createElement('div');
      spacer.style.height = '3000px';
      element.appendChild(spacer);
      void element.offsetHeight;
    }
    const style = getComputedStyle(element);
    const width = element.offsetWidth - element.clientWidth -
      (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0);
    spacer?.remove();
    return Math.round(width);
  })()`)
}

async function screenshot(name: string): Promise<void> {
  const result = await send<ScreenshotResponse>('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(outDir, `${name}.png`), Buffer.from(result.data, 'base64'))
}

interface DocumentScrollReport {
  scrollbarStrip: number
  scrollHeight: number
  clientHeight: number
  scrollY: number
}

/**
 * The document itself must never scroll: the shell is a fixed viewport and
 * every surface scrolls in its own inner column. The reserved strip is only
 * one symptom — a 1px range also paints a full-track thumb at the window edge
 * — so assert the strip, the range, and an actual scroll attempt.
 */
async function checkDocumentDoesNotScroll(context: string): Promise<void> {
  const report = await evaluate<DocumentScrollReport>(`(() => {
    const root = document.documentElement;
    const result = {
      scrollbarStrip: window.innerWidth - root.clientWidth,
      scrollHeight: root.scrollHeight,
      clientHeight: root.clientHeight,
      scrollY: 0
    };
    window.scrollTo(0, 5);
    result.scrollY = window.scrollY;
    window.scrollTo(0, 0);
    return result;
  })()`)
  check(
    report.scrollbarStrip === 0 &&
      report.scrollHeight <= report.clientHeight &&
      report.scrollY === 0,
    `the document reserves no window-edge scrollbar and no scroll range (${context})`,
    JSON.stringify(report)
  )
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

async function focusEditorAtEnd(): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const editor = document.querySelector('.tiptap');
    if (!editor) return false;
    editor.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
    return true;
  })()`)
}

async function counts(): Promise<{ paragraphs: number; breaks: number }> {
  return evaluate<{ paragraphs: number; breaks: number }>(`(() => {
    const editor = document.querySelector('.tiptap');
    return {
      paragraphs: editor?.querySelectorAll(':scope > p').length ?? 0,
      breaks: editor?.querySelectorAll('br:not(.ProseMirror-trailingBreak)').length ?? 0
    };
  })()`)
}

/**
 * Wide-window studio controls live in the one document-bar overflow menu; the
 * menu is opened first so the same driver works at every viewport width.
 */
async function openChromeMenu(): Promise<void> {
  // A saved report adds a version menu and the actions menu nests its own
  // version selector, so target the labelled actions trigger explicitly.
  await evaluate(
    `(() => { const trigger = document.querySelector('main header button[aria-label="更多操作"]'); if (trigger && trigger.getAttribute('aria-expanded') !== 'true') trigger.click(); return true; })()`
  )
}

interface MenuRowReport {
  items: number
  labels: string[]
  missing: string[]
  hasVersionMenu: boolean
}

/** Every row in the open More actions menu must carry one decorative SVG. */
async function menuRowReport(): Promise<MenuRowReport> {
  return evaluate<MenuRowReport>(`(() => {
    const menu = document.querySelector('main header [role="menu"][aria-label="更多操作"]');
    const items = [...(menu?.querySelectorAll('[role="menuitem"]') ?? [])];
    return {
      items: items.length,
      labels: items.map((entry) =>
        ((entry.innerText || '').trim() || entry.getAttribute('aria-label') || '').trim()
      ),
      missing: items
        .filter((entry) => !entry.querySelector('svg[aria-hidden="true"]'))
        .map((entry) => (entry.innerText || '').trim() || entry.tagName),
      hasVersionMenu: items.some((entry) => entry.getAttribute('aria-haspopup') === 'menu')
    };
  })()`)
}

async function checkMenuRows(label: string, expected: string[]): Promise<void> {
  const report = await menuRowReport()
  check(
    report.items > 0 &&
      report.missing.length === 0 &&
      expected.every((entry) => report.labels.some((row) => row.includes(entry))),
    label,
    JSON.stringify(report)
  )
}

async function pressEnter(shift = false, meta = false): Promise<void> {
  const modifiers = (shift ? 8 : 0) | (meta ? 4 : 0)
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
    modifiers
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
    modifiers
  })
}

async function pressTab(shift = false): Promise<void> {
  const modifiers = shift ? 8 : 0
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9,
    modifiers
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9,
    modifiers
  })
}

async function mouseClick(x: number, y: number): Promise<void> {
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}

async function commitCdpComposition(text: string): Promise<void> {
  await send('Input.imeSetComposition', {
    text,
    selectionStart: text.length,
    selectionEnd: text.length
  })
  await send('Input.insertText', { text })
  await pressEnter()
  await sleep(120)
}

async function pasteIntoEditor(text: string, html?: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const editor = document.querySelector('.tiptap');
    if (!editor) return false;
    editor.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
    const data = new DataTransfer();
    data.setData('text/plain', ${JSON.stringify(text)});
    ${html === undefined ? '' : `data.setData('text/html', ${JSON.stringify(html)});`}
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    editor.dispatchEvent(event);
    return true;
  })()`)
}

/** Replace the whole draft so the clean run cannot keep a prior issue quote. */
async function replaceEditorText(text: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const editor = document.querySelector('.tiptap');
    if (!editor) return false;
    editor.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.execCommand('insertText', false, ${JSON.stringify(text)});
    return true;
  })()`)
}

async function commitComposition(text: string, shift = false): Promise<void> {
  await evaluate(`(() => {
    const editor = document.querySelector('.tiptap');
    if (!editor) return false;
    editor.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    document.execCommand('insertText', false, ${JSON.stringify(text)});
    editor.dispatchEvent(
      new CompositionEvent('compositionend', { bubbles: true, data: ${JSON.stringify(text)} })
    );
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
      shiftKey: ${shift}
    });
    Object.defineProperty(event, 'keyCode', { value: 13 });
    editor.dispatchEvent(event);
    return true;
  })()`)
  await sleep(120)
}

if (!(await waitFor(`Boolean(document.querySelector('.tiptap'))`, 'writing editor mounts'))) {
  process.exit(1)
}

if (!(await focusEditorAtEnd())) {
  check(false, 'writing editor takes focus')
  process.exit(1)
}
await sleep(120)

// A real mouse click on the editor must not paint the keyboard focus ring,
// while Tab-driven focus still does. Both are computed-style assertions.
const clickPoints = await evaluate<{
  editor: { x: number; y: number }
  title: { x: number; y: number }
} | null>(`(() => {
  const editor = document.querySelector('.tiptap');
  const title = document.querySelector('main h1');
  if (!editor || !title) return null;
  const editorRect = editor.getBoundingClientRect();
  const titleRect = title.getBoundingClientRect();
  return {
    editor: {
      x: editorRect.left + Math.min(120, Math.max(20, editorRect.width / 2)),
      y: editorRect.top + Math.min(40, Math.max(8, editorRect.height / 2))
    },
    title: {
      x: titleRect.left + Math.min(40, Math.max(8, titleRect.width / 2)),
      y: titleRect.top + titleRect.height / 2
    }
  };
})()`)
check(clickPoints !== null, 'editor and title coordinates are measurable')
if (clickPoints) {
  await mouseClick(clickPoints.title.x, clickPoints.title.y)
  await mouseClick(clickPoints.editor.x, clickPoints.editor.y)
  await sleep(120)
  const pointerRing = await evaluate<{
    active: boolean
    modality: string
    outlineStyle: string
    outlineWidth: string
  }>(`(() => {
    const editor = document.querySelector('.tiptap');
    const style = editor ? getComputedStyle(editor) : null;
    return {
      active: Boolean(editor && document.activeElement === editor),
      modality: document.documentElement.dataset.inputModality ?? '',
      outlineStyle: style?.outlineStyle ?? '',
      outlineWidth: style?.outlineWidth ?? ''
    };
  })()`)
  check(
    pointerRing.active && pointerRing.modality === 'pointer' && pointerRing.outlineStyle === 'none',
    'a real mouse click focuses the editor with no black focus outline',
    JSON.stringify(pointerRing)
  )

  await evaluate(
    `document.querySelector('main header button[aria-haspopup="menu"]')?.focus(); true`
  )
  let keyboardRing: {
    active: boolean
    modality: string
    outlineStyle: string
    outlineWidth: string
  } | null = null
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await pressTab()
    await sleep(80)
    keyboardRing = await evaluate<{
      active: boolean
      modality: string
      outlineStyle: string
      outlineWidth: string
    }>(`(() => {
      const editor = document.querySelector('.tiptap');
      const style = editor ? getComputedStyle(editor) : null;
      return {
        active: Boolean(editor && document.activeElement === editor),
        modality: document.documentElement.dataset.inputModality ?? '',
        outlineStyle: style?.outlineStyle ?? '',
        outlineWidth: style?.outlineWidth ?? ''
      };
    })()`)
    if (keyboardRing.active) break
  }
  check(
    keyboardRing?.active === true &&
      keyboardRing.modality === 'keyboard' &&
      keyboardRing.outlineStyle === 'solid' &&
      keyboardRing.outlineWidth === '2px',
    'Tab focus keeps the visible editor ring',
    JSON.stringify(keyboardRing)
  )
  await focusEditorAtEnd()
  await sleep(80)
}

const beforeCdpIme = await counts()
await commitCdpComposition('ime')
const afterCdpIme = await counts()
check(
  afterCdpIme.paragraphs === beforeCdpIme.paragraphs && afterCdpIme.breaks === beforeCdpIme.breaks,
  'a real Chromium IME commit with Enter adds no paragraph or hard break',
  JSON.stringify({ beforeCdpIme, afterCdpIme })
)

await focusEditorAtEnd()
const beforeIme = await counts()
await commitComposition('abc')
const afterIme = await counts()
check(
  afterIme.paragraphs === beforeIme.paragraphs && afterIme.breaks === beforeIme.breaks,
  'committing an IME candidate with Enter adds no paragraph or hard break',
  JSON.stringify({ beforeIme, afterIme })
)

const beforePlain = await counts()
await pressEnter()
await sleep(120)
const afterPlain = await counts()
check(
  afterPlain.paragraphs === beforePlain.paragraphs + 1 && afterPlain.breaks === beforePlain.breaks,
  'the next plain Enter starts a paragraph and adds no hard break',
  JSON.stringify({ beforePlain, afterPlain })
)

const beforeShiftIme = await counts()
await commitComposition('def', true)
const afterShiftIme = await counts()
check(
  afterShiftIme.paragraphs === beforeShiftIme.paragraphs &&
    afterShiftIme.breaks === beforeShiftIme.breaks,
  'committing an IME candidate with Shift+Enter adds no paragraph or hard break',
  JSON.stringify({ beforeShiftIme, afterShiftIme })
)

await focusEditorAtEnd()
const beforeShift = await counts()
await pressEnter(true)
await sleep(120)
const afterShift = await counts()
check(
  afterShift.paragraphs === beforeShift.paragraphs + 1 && afterShift.breaks === beforeShift.breaks,
  'a plain Shift+Enter starts a paragraph and adds no hard break',
  JSON.stringify({ beforeShift, afterShift })
)

await focusEditorAtEnd()
const beforeMod = await counts()
await pressEnter(false, true)
await sleep(120)
const afterMod = await counts()
check(
  afterMod.paragraphs === beforeMod.paragraphs && afterMod.breaks === beforeMod.breaks,
  'Cmd+Enter never inserts a hard break',
  JSON.stringify({ beforeMod, afterMod })
)

await focusEditorAtEnd()
const beforePaste = await counts()
const pastedPlain = await pasteIntoEditor(
  'first pasted line\nsecond pasted line\nthird pasted line'
)
await sleep(160)
const afterPaste = await counts()
check(
  pastedPlain && afterPaste.paragraphs >= beforePaste.paragraphs + 2 && afterPaste.breaks === 0,
  'multiline plain-text paste creates paragraphs, never hard breaks',
  JSON.stringify({ beforePaste, afterPaste })
)
check(
  await evaluate<boolean>(`(() => {
    const text = document.querySelector('.tiptap')?.innerText ?? '';
    return (
      text.includes('first pasted line') &&
      text.includes('second pasted line') &&
      text.includes('third pasted line')
    );
  })()`),
  'plain-text paste keeps every line'
)

await focusEditorAtEnd()
const beforeHtmlPaste = await counts()
const pastedHtml = await pasteIntoEditor('alpha\nbeta\ngamma', '<p>alpha<br>beta</p><p>gamma</p>')
await sleep(160)
const afterHtmlPaste = await counts()
check(
  pastedHtml &&
    afterHtmlPaste.paragraphs >= beforeHtmlPaste.paragraphs + 2 &&
    afterHtmlPaste.breaks === 0,
  'HTML paste with line breaks creates paragraphs, never hard breaks',
  JSON.stringify({ beforeHtmlPaste, afterHtmlPaste })
)
check(
  await evaluate<boolean>(`(() => {
    const text = document.querySelector('.tiptap')?.innerText ?? '';
    return text.includes('alpha') && text.includes('beta') && text.includes('gamma');
  })()`),
  'HTML paste keeps every line'
)

const skipLinkProbe = await evaluate<{
  restClip: string
  restHitsLink: boolean
  restTop: number
  focusClip: string
  focusHitsLink: boolean
  focusTop: number
  titleBarBottom: number
} | null>(`(() => {
  const link = document.querySelector('a[href="#main-surface"]');
  const bar = document.querySelector('[data-title-bar]');
  if (!link || !bar) return null;
  const rect = link.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const hitsLink = () => {
    const hit = document.elementFromPoint(x, y);
    return Boolean(hit && link.contains(hit));
  };
  const restClip = getComputedStyle(link).clipPath;
  const restHitsLink = hitsLink();
  link.focus();
  return {
    restClip,
    restHitsLink,
    restTop: Math.round(rect.top),
    focusClip: getComputedStyle(link).clipPath,
    focusHitsLink: hitsLink(),
    focusTop: Math.round(link.getBoundingClientRect().top),
    titleBarBottom: Math.round(bar.getBoundingClientRect().bottom)
  };
})()`)
check(Boolean(skipLinkProbe), 'the shell carries a skip link to the main surface')
check(
  skipLinkProbe !== null &&
    skipLinkProbe.restClip !== 'none' &&
    skipLinkProbe.restClip !== '' &&
    !skipLinkProbe.restHitsLink,
  'the skip link is clipped and untargetable at rest',
  JSON.stringify(skipLinkProbe)
)
check(
  skipLinkProbe !== null && skipLinkProbe.focusClip === 'none' && skipLinkProbe.focusHitsLink,
  'focus reveals the skip link',
  JSON.stringify(skipLinkProbe)
)
check(
  skipLinkProbe !== null &&
    skipLinkProbe.focusTop >= skipLinkProbe.titleBarBottom &&
    skipLinkProbe.focusTop === skipLinkProbe.restTop,
  'the revealed skip link sits below the title bar without moving',
  JSON.stringify(skipLinkProbe)
)

const skipLinkActivated = await evaluate<boolean>(`(() => {
  const link = document.querySelector('a[href="#main-surface"]');
  if (!link) return false;
  link.click();
  return true;
})()`)
check(skipLinkActivated, 'the skip link is activatable')
const skippedToMain = await waitFor(
  `document.activeElement?.id === 'main-surface'`,
  'skip-link activation settles on the main surface',
  2000
)
check(skippedToMain, 'skip-link activation focuses the main surface')

const footerProbe = await evaluate<{
  count: string
  height: number
  bottom: number
  viewport: number
  token: string
} | null>(`(() => {
  const footer = document.querySelector('main footer');
  const scroller = document.querySelector('.doc-editor')?.closest('section');
  if (!footer || !scroller) return null;
  const count = (footer.innerText || '').trim();
  scroller.scrollTop = scroller.scrollHeight;
  const rect = footer.getBoundingClientRect();
  return {
    count,
    height: Math.round(rect.height),
    bottom: Math.round(rect.bottom),
    viewport: window.innerHeight,
    token: getComputedStyle(document.documentElement).getPropertyValue('--chrome-footer').trim()
  };
})()`)
check(
  footerProbe !== null &&
    footerProbe.count.length > 0 &&
    footerProbe.height === 44 &&
    footerProbe.token === '44px' &&
    footerProbe.bottom <= footerProbe.viewport + 1 &&
    footerProbe.bottom > 0,
  'the writing count stays in a 44px fixed footer while the prose scrolls',
  JSON.stringify(footerProbe)
)
check(
  await evaluate<boolean>(`(() => {
    const footer = document.querySelector('main [data-footer="writing"]');
    if (!footer) return false;
    const bounds = footer.getBoundingClientRect();
    return [...footer.querySelectorAll('*')].every((entry) => {
      const rect = entry.getBoundingClientRect();
      return rect.top >= bounds.top - 0.5 && rect.bottom <= bounds.bottom + 0.5;
    });
  })()`),
  'the writing footer keeps every control inside its 44px row'
)
await checkDocumentDoesNotScroll('writing, expanded rail')
check(
  await evaluate<boolean>(`(() => {
    const footer = document.querySelector('main [data-footer="writing"]');
    if (!footer) return false;
    const text = footer.innerText || '';
    const primary = footer.querySelector('[data-primary-action]');
    const secondary = footer.querySelector('[data-secondary-action]');
    return (
      footer.querySelectorAll('input, [role="listbox"]').length === 0 &&
      !text.includes('写作模型') &&
      !text.includes('推理强度') &&
      /\\d/.test(text) &&
      Boolean(primary) &&
      (primary?.innerText || '').trim().includes('检查错误') &&
      Boolean(secondary)
    );
  })()`),
  'the writing footer carries the count and the workspace actions, with no model or effort controls'
)
check(
  await evaluate<boolean>(`(() => {
    const rail = document.querySelector('aside [data-footer="rail"]');
    if (!rail) return false;
    const text = rail.innerText || '';
    return !text.includes('测试连接') && !text.includes('已保存') && !text.includes('未连接');
  })()`),
  'the rail foot carries no provider status or inline verify action'
)
const railFootGeometry = await evaluate<{
  triggerHeight: number
  footHeight: number
  triggerBottom: number
  footBottom: number
  viewportBottom: number
} | null>(`(() => {
  const foot = document.querySelector('aside [data-footer="rail"]');
  const trigger = foot?.querySelector(':scope > button');
  if (!foot || !trigger) return null;
  const footRect = foot.getBoundingClientRect();
  const triggerRect = trigger.getBoundingClientRect();
  return {
    triggerHeight: triggerRect.height,
    footHeight: footRect.height,
    triggerBottom: triggerRect.bottom,
    footBottom: footRect.bottom,
    viewportBottom: window.innerHeight
  };
})()`)
check(
  railFootGeometry !== null &&
    railFootGeometry.triggerHeight <= railFootGeometry.footHeight + 0.5 &&
    railFootGeometry.triggerBottom <= railFootGeometry.footBottom + 0.5 &&
    railFootGeometry.triggerBottom <= railFootGeometry.viewportBottom + 0.5,
  'the rail profile trigger fits inside its 44px foot and the window bottom',
  JSON.stringify(railFootGeometry)
)

const titleBar = await evaluate<{ left: number; top: number } | null>(`(() => {
  const bar = document.querySelector('[data-title-bar]');
  const toggle = bar?.querySelector('button[aria-label="收起侧栏"]');
  if (!bar || !toggle) return null;
  const rect = toggle.getBoundingClientRect();
  return { left: Math.round(rect.left), top: Math.round(rect.top) };
})()`)
check(Boolean(titleBar), 'the shell has a title-bar sidebar control')
check(
  await evaluate<boolean>(
    `getComputedStyle(document.querySelector('[data-title-bar]')).getPropertyValue('-webkit-app-region') === 'drag'`
  ),
  'the title bar is a draggable region'
)

const collapseClicked = await evaluate<boolean>(`(() => {
  const button = document.querySelector('[data-title-bar] button[aria-label="收起侧栏"]');
  if (!button) return false;
  button.click();
  return true;
})()`)
const collapsed = collapseClicked
  ? await waitFor(
      `Math.round(document.querySelector('aside').getBoundingClientRect().width) === 64`,
      'the title-bar control collapses the sidebar',
      2000
    )
  : false
check(collapsed, 'the title-bar control collapses the sidebar')
// The width transition is 220ms; measure only after it has fully settled.
await sleep(350)
const collapsedRail = await evaluate<{
  railCenter: number
  icons: { x: number; y: number }[]
  heights: number[]
} | null>(`(() => {
  const rail = document.querySelector('aside[data-rail]');
  const buttons = [...document.querySelectorAll('aside nav button')];
  const icons = buttons.map((button) => button.querySelector('svg')).filter(Boolean);
  if (!rail || buttons.length !== 5 || icons.length !== 5) return null;
  const railRect = rail.getBoundingClientRect();
  return {
    railCenter: railRect.left + railRect.width / 2,
    icons: icons.map((icon) => {
      const rect = icon.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }),
    heights: buttons.map((button) => button.getBoundingClientRect().height)
  };
})()`)
const iconCenters = collapsedRail?.icons.map((icon) => icon.x) ?? []
const iconXs = iconCenters.length === 5 ? iconCenters : [0]
const iconGaps =
  collapsedRail?.icons.slice(1).map((icon, index) => icon.y - collapsedRail.icons[index]!.y) ?? []
check(
  collapsedRail !== null && Math.max(...iconXs) - Math.min(...iconXs) <= 0.5,
  'all collapsed rail icons share one horizontal center',
  JSON.stringify(collapsedRail?.icons)
)
check(
  collapsedRail !== null &&
    Math.max(...(collapsedRail?.heights ?? [0])) - Math.min(...(collapsedRail?.heights ?? [0])) <=
      0.5,
  'all collapsed rail items share one height',
  JSON.stringify(collapsedRail?.heights)
)
check(
  iconGaps.length === 4 && iconGaps.every((gap) => Math.abs(gap - iconGaps[0]!) <= 0.5),
  'collapsed rail icons keep consistent vertical spacing',
  JSON.stringify(iconGaps)
)
check(
  collapsedRail !== null && iconCenters.every((x) => Math.abs(x - collapsedRail.railCenter) <= 1),
  'collapsed rail icons sit on the rail center',
  JSON.stringify({ railCenter: collapsedRail?.railCenter, iconCenters })
)
const collapsedTitleBar = await evaluate<{ left: number; top: number } | null>(`(() => {
  const button = document.querySelector('[data-title-bar] button[aria-label="展开侧栏"]');
  if (!button) return null;
  const rect = button.getBoundingClientRect();
  return { left: Math.round(rect.left), top: Math.round(rect.top) };
})()`)
check(
  Boolean(titleBar && collapsedTitleBar) &&
    titleBar?.left === collapsedTitleBar?.left &&
    titleBar?.top === collapsedTitleBar?.top,
  'the sidebar control stays in the same place while collapsed',
  JSON.stringify({ titleBar, collapsedTitleBar })
)
check(
  await evaluate<boolean>(
    `Boolean(document.querySelector('[data-title-bar] button[aria-label="展开侧栏"]'))`
  ),
  'the collapsed rail keeps the expand control'
)
await checkDocumentDoesNotScroll('writing, collapsed rail')
check(
  await evaluate<boolean>(`(() => {
    const writing = document.querySelector('main [data-footer="writing"]');
    const rail = document.querySelector('aside [data-footer="rail"]');
    if (!writing || !rail) return false;
    const a = writing.getBoundingClientRect();
    const b = rail.getBoundingClientRect();
    return Math.abs(a.bottom - b.bottom) <= 1 && Math.abs(a.height - b.height) <= 1 && Math.round(a.height) === 44;
  })()`),
  'the rail and writing footers share one continuous bottom rule while collapsed'
)
await evaluate<boolean>(`(() => {
  const button = document.querySelector('[data-title-bar] button[aria-label="展开侧栏"]');
  if (!button) return false;
  button.click();
  return true;
})()`)
await waitFor(
  `Math.round(document.querySelector('aside').getBoundingClientRect().width) === 208`,
  'the title-bar control expands the sidebar',
  2000
)
check(
  await evaluate<boolean>(`(() => {
    const writing = document.querySelector('main [data-footer="writing"]');
    const rail = document.querySelector('aside [data-footer="rail"]');
    if (!writing || !rail) return false;
    const a = writing.getBoundingClientRect();
    const b = rail.getBoundingClientRect();
    return Math.abs(a.bottom - b.bottom) <= 1 && Math.abs(a.height - b.height) <= 1 && Math.round(a.height) === 44;
  })()`),
  'the rail and writing footers share one continuous bottom rule while expanded'
)

const profileMenuOpened = await evaluate<boolean>(`(() => {
  const trigger = document.querySelector('aside [aria-haspopup="dialog"]');
  if (!trigger) return false;
  trigger.click();
  return true;
})()`)
check(profileMenuOpened, 'the profile menu opens from the rail foot')
check(
  await waitFor(
    `[...document.querySelectorAll('[aria-haspopup="dialog"] + div button')].some(
      (button) => (button.innerText || '').trim() === '设置…'
    ) || [...document.querySelectorAll('button')].some(
      (button) => (button.innerText || '').trim() === '设置…'
    )`,
    'the profile menu carries Settings'
  ),
  'the profile menu carries Settings'
)
check(
  (await scrollbarStripWidth(`document.querySelector('aside [role="dialog"]')`, true)) === 6,
  'the profile popover keeps the slim 6px thumb'
)
check(
  !(await evaluate<boolean>(`[...document.querySelectorAll('aside nav button')].some(
    (button) => (button.innerText || '').trim() === '设置'
  )`)),
  'Settings no longer occupies a rail destination'
)
const openedSettings = await evaluate<boolean>(`(() => {
  const button = [...document.querySelectorAll('button')].find(
    (entry) => (entry.innerText || '').trim() === '设置…'
  );
  if (!button) return false;
  button.click();
  return true;
})()`)
check(openedSettings, 'Settings opens from the profile menu')
await waitFor(
  `Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))`,
  'the Settings window mounts'
)
check(
  await evaluate<boolean>(`(() => {
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    if (!dialog) return false;
    const text = dialog.innerText || '';
    return text.includes('当前档案') && text.includes('模型与连接') && text.includes('日志');
  })()`),
  'the Settings window exposes Current profile, Model & connection, and Logs'
)
await screenshot('settings-window')
const modelsBeforeConnectionTab = modelsCalls
const clickSettingsTab = async (label: string): Promise<boolean> =>
  evaluate<boolean>(`(() => {
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    const button = dialog
      ? [...dialog.querySelectorAll('nav button')].find(
          (entry) => (entry.innerText || '').trim() === '${label}'
        )
      : null;
    if (!button) return false;
    button.click();
    return true;
  })()`)
check(await clickSettingsTab('模型与连接'), 'the Model & connection tab opens')
for (let attempt = 0; attempt < 50 && modelsCalls === modelsBeforeConnectionTab; attempt += 1) {
  await sleep(100)
}
check(
  modelsCalls === modelsBeforeConnectionTab + 1,
  'opening Model & connection fetches models once',
  String(modelsCalls)
)
await sleep(300)
await clickSettingsTab('当前档案')
await clickSettingsTab('模型与连接')
for (let attempt = 0; attempt < 50 && modelsCalls === modelsBeforeConnectionTab + 1; attempt += 1) {
  await sleep(100)
}
check(
  modelsCalls === modelsBeforeConnectionTab + 2,
  'reopening Model & connection fetches models again',
  String(modelsCalls)
)
const closedSettings = await evaluate<boolean>(`(() => {
  const button = document.querySelector('[role="dialog"][aria-modal="true"] button[aria-label="关闭设置"]');
  if (!button) return false;
  button.click();
  return true;
})()`)
check(closedSettings, 'the Settings window has a close control')
await waitFor(
  `!document.querySelector('[role="dialog"][aria-modal="true"]')`,
  'the Settings window closes'
)

const railJournal = await evaluate<boolean>(`(() => {
  const button = document.querySelector('aside nav button[data-surface="journal"]');
  if (!button) return false;
  button.click();
  return true;
})()`)
check(railJournal, 'journal rail item is available')
await waitFor(
  `[...document.querySelectorAll('main *')].some(
    (element) => element.scrollHeight > element.clientHeight + 100
  )`,
  'journal surface has a scroll container'
)

const scrollerFound = await evaluate<boolean>(`(() => {
  const element = [...document.querySelectorAll('main *')].find(
    (entry) => entry.scrollHeight > entry.clientHeight + 100
  );
  if (!element) return false;
  window.__semaScrollTest = element;
  element.scrollTop = 0;
  return true;
})()`)
check(scrollerFound, 'scroll container is available')
check(
  (await scrollbarStripWidth('window.__semaScrollTest')) === 0,
  'the journal surface reserves no scrollbar strip'
)
await sleep(180)
check(
  (await evaluate<string | null>(`window.__semaScrollTest.getAttribute('data-scroll-edge')`)) ===
    'top',
  'the scroll-edge attribute marks the top'
)

await evaluate<number>(`(() => {
  const element = window.__semaScrollTest;
  const max = element.scrollHeight - element.clientHeight;
  element.scrollTop = Math.floor(max / 2);
  return element.scrollTop;
})()`)
await sleep(180)
check(
  (await evaluate<string | null>(`window.__semaScrollTest.getAttribute('data-scroll-edge')`)) ===
    null,
  'the scroll-edge attribute clears in the middle'
)

await evaluate<number>(`(() => {
  const element = window.__semaScrollTest;
  element.scrollTop = element.scrollHeight;
  return element.scrollTop;
})()`)
await sleep(180)
check(
  (await evaluate<string | null>(`window.__semaScrollTest.getAttribute('data-scroll-edge')`)) ===
    'bottom',
  'the scroll-edge attribute marks the bottom'
)
await checkDocumentDoesNotScroll('journal, expanded rail')

const blankTitle = `blank-history-smoke-${Date.now()}`
const createdBlank = await evaluate<boolean>(`(async () => {
  const document = await window.sema.documents.create('p1', {
    title: ${JSON.stringify(blankTitle)},
    kind: 'free',
    targetWords: 20
  });
  return Boolean(document.id);
})()`)
check(createdBlank, 'an untouched blank document can be created')

const railHistory = await evaluate<boolean>(`(() => {
  const button = document.querySelector('aside nav button[data-surface="history"]');
  if (!button) return false;
  button.click();
  return true;
})()`)
check(railHistory, 'history rail item is available')
await waitFor(`Boolean(document.querySelector('main h1'))`, 'history surface mounts')
await sleep(350)
await checkDocumentDoesNotScroll('history, expanded rail')
check(
  !(await evaluate<boolean>(
    `(document.querySelector('main')?.innerText || '').includes(${JSON.stringify(blankTitle)})`
  )),
  'History hides an untouched blank draft'
)

const railWriting = await evaluate<boolean>(`(() => {
  const button = document.querySelector('aside nav button[data-surface="writing"]');
  if (!button) return false;
  button.click();
  return true;
})()`)
check(railWriting, 'writing rail item is available')
await waitFor(`Boolean(document.querySelector('.tiptap'))`, 'the writing editor remounts on return')
await sleep(250)
check(
  await evaluate<boolean>(`Boolean(document.activeElement?.closest('.doc-editor'))`),
  'returning to Writing places the caret in the editor',
  await evaluate<string>(`document.activeElement?.tagName ?? ''`)
)

const resetDocument = await evaluate<boolean>(`(async () => {
  const documents = await window.sema.documents.list('p1');
  const newest = documents[0];
  if (!newest) return false;
  const text = Array.from({ length: 100 }, () => 'word').join(' ');
  await window.sema.documents.saveWorking('p1', newest.id, {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
  });
  return true;
})()`)
check(resetDocument, 'the active draft is long enough for feedback')
await send('Page.reload')
await waitFor(`Boolean(document.querySelector('.tiptap'))`, 'writing editor remounts')

await waitFor(
  `(() => {
    const button = document.querySelector('main [data-primary-action]');
    return Boolean(button) && !button.disabled;
  })()`,
  'the feedback action becomes ready after reload'
)
const primaryStyle = await evaluate<{
  fontSize: string
  color: string
  background: string
} | null>(`(() => {
  const button = document.querySelector('main [data-primary-action]');
  if (!button) return null;
  const style = getComputedStyle(button);
  return { fontSize: style.fontSize, color: style.color, background: style.backgroundColor };
})()`)
check(
  primaryStyle?.fontSize === '13px' && primaryStyle.color !== primaryStyle.background,
  'the default primary button keeps its 13px size and accent ink',
  JSON.stringify(primaryStyle)
)
const docbarShape = await evaluate<{
  headerPrimary: boolean
  headerSecondary: boolean
  modes: number
  more: boolean
  title: string
  footerPrimary: boolean
} | null>(`(() => {
  const header = document.querySelector('main header');
  const footer = document.querySelector('main [data-footer="writing"]');
  if (!header || !footer) return null;
  return {
    headerPrimary: Boolean(header.querySelector('[data-primary-action]')),
    headerSecondary: Boolean(header.querySelector('[data-secondary-action]')),
    modes: header.querySelectorAll('button[data-mode]').length,
    more: Boolean(header.querySelector('button[aria-label="更多操作"]')),
    title: (header.innerText || '').trim(),
    footerPrimary: Boolean(footer.querySelector('[data-primary-action]'))
  };
})()`)
check(
  docbarShape !== null &&
    !docbarShape.headerPrimary &&
    !docbarShape.headerSecondary &&
    docbarShape.modes === 3 &&
    docbarShape.more &&
    docbarShape.footerPrimary,
  'the document bar keeps identity, the workspace switch and More actions; Writing owns its action in the footer',
  JSON.stringify(docbarShape)
)
// The connection is the single source of model/effort; no document carries an override.
const documentHasNoRunSettings = await evaluate<boolean>(
  `window.sema.documents.list('p1').then((documents) =>
    documents.every((entry) =>
      !Object.hasOwn(entry.meta, 'modelId') && !Object.hasOwn(entry.meta, 'effort')
    )
  )`
)
check(documentHasNoRunSettings, 'no document carries per-writing model or effort state')

feedbackDelayMs = 3000
const startedFeedback = await evaluate<boolean>(`(() => {
  const button = document.querySelector('main [data-primary-action]');
  if (!button || button.disabled) return false;
  button.click();
  return true;
})()`)
check(startedFeedback, 'feedback starts from the full draft')

// Full-surface review loading: the whole writing surface dims, the document
// goes read-only, Cancel takes focus, and only the rail remains usable.
await waitFor(
  `Boolean(document.querySelector('[data-readonly="true"][aria-busy="true"]'))`,
  'the review loading overlay mounts',
  4000
)
interface ReviewDialogGeometry {
  overlay: boolean
  overlayText: string
  overlayPosition: string
  overlayPointer: string
  dialogPointer: string
  overlayMatchesPane: boolean
  horizontallyCentered: boolean
  verticallyCentered: boolean
  clearsInspector: boolean
  inspectorPresent: boolean
  dimmed: boolean
  busy: boolean
  editorReadOnly: boolean
  activeCancel: boolean
  railUsable: boolean
  dialog: { width: number; height: number } | null
  pane: { width: number; height: number } | null
}

const reviewDialogGeometry = `(() => {
  const overlay = document.querySelector('[data-readonly="true"][aria-busy="true"]');
  const pane = document.querySelector('[data-editor-pane]');
  const dialog = document.querySelector('[data-review-dialog]');
  const inspector = document.querySelector('main aside');
  const overlayRect = overlay?.getBoundingClientRect() ?? null;
  const paneRect = pane?.getBoundingClientRect() ?? null;
  const dialogRect = dialog?.getBoundingClientRect() ?? null;
  const inspectorRect = inspector?.getBoundingClientRect() ?? null;
  const dimmed = [...document.querySelectorAll('main div')].some((element) => {
    const style = getComputedStyle(element);
    // Text stays selectable during review; document actions are disabled.
    return style.opacity === '0.45';
  });
  const editor = document.querySelector('.tiptap');
  const active = document.activeElement;
  const rail = document.querySelector('aside nav button[data-surface="journal"]');
  const railStyle = rail ? getComputedStyle(rail) : null;
  return {
    overlay: Boolean(overlay),
    overlayText: overlay?.innerText ?? '',
    overlayPosition: overlay ? getComputedStyle(overlay).position : '',
    overlayPointer: overlay ? getComputedStyle(overlay).pointerEvents : '',
    dialogPointer: dialog ? getComputedStyle(dialog).pointerEvents : '',
    overlayMatchesPane: Boolean(
      overlayRect &&
        paneRect &&
        Math.abs(overlayRect.left - paneRect.left) <= 1 &&
        Math.abs(overlayRect.top - paneRect.top) <= 1 &&
        Math.abs(overlayRect.right - paneRect.right) <= 1 &&
        Math.abs(overlayRect.bottom - paneRect.bottom) <= 1
    ),
    horizontallyCentered: Boolean(
      dialogRect &&
        paneRect &&
        Math.abs(
          (dialogRect.left + dialogRect.right) / 2 - (paneRect.left + paneRect.right) / 2
        ) <= 1.5
    ),
    verticallyCentered: Boolean(
      dialogRect &&
        paneRect &&
        Math.abs(
          (dialogRect.top + dialogRect.bottom) / 2 - (paneRect.top + paneRect.bottom) / 2
        ) <= 1.5
    ),
    clearsInspector:
      !overlayRect ||
      !inspectorRect ||
      overlayRect.right <= inspectorRect.left + 1 ||
      overlayRect.bottom <= inspectorRect.top + 1 ||
      overlayRect.left >= inspectorRect.right - 1 ||
      overlayRect.top >= inspectorRect.bottom - 1,
    inspectorPresent: Boolean(inspector),
    dimmed,
    busy: Boolean(document.querySelector('[aria-busy="true"]')),
    editorReadOnly:
      editor?.getAttribute('contenteditable') === 'false' &&
      editor?.getAttribute('aria-readonly') === 'true',
    activeCancel: (active?.innerText || '').trim() === '取消',
    railUsable: Boolean(rail) && railStyle?.pointerEvents !== 'none' && railStyle?.opacity !== '0.45',
    dialog: dialogRect ? { width: dialogRect.width, height: dialogRect.height } : null,
    pane: paneRect ? { width: paneRect.width, height: paneRect.height } : null
  };
})()`

const loading = await evaluate<ReviewDialogGeometry>(reviewDialogGeometry)
check(
  loading.overlay && loading.overlayText.includes('批改中…'),
  'the loading overlay reports 批改中…',
  JSON.stringify(loading)
)
check(
  loading.overlayPosition === 'absolute' && loading.overlayMatchesPane,
  'the reviewing overlay covers only the editor pane',
  JSON.stringify(loading)
)
check(
  loading.horizontallyCentered && loading.verticallyCentered,
  'the reviewing dialog is centered in the editor pane',
  JSON.stringify(loading)
)
check(
  loading.clearsInspector && !loading.inspectorPresent,
  'the writing run shows no inspector; the overlay is the only surface status',
  JSON.stringify(loading)
)
check(
  loading.overlayPointer === 'none' && loading.dialogPointer === 'auto',
  'the dimmed draft stays selectable while the dialog keeps its own pointer target',
  JSON.stringify(loading)
)
check(
  loading.dimmed && loading.busy,
  'the writing surface is dimmed during review',
  JSON.stringify(loading)
)
check(loading.editorReadOnly, 'the document is read-only during review')
check(loading.activeCancel, 'Cancel holds focus while the review streams')
check(loading.railUsable, 'the rail stays usable while the review streams')

// The stacked layout keeps the same editor-pane center and leaves the
// inspector absent in the writing workspace.
await send('Emulation.setDeviceMetricsOverride', {
  width: 680,
  height: 820,
  deviceScaleFactor: 1,
  mobile: false
})
await sleep(250)
const narrowLoading = await evaluate<ReviewDialogGeometry>(reviewDialogGeometry)
check(
  narrowLoading.overlayMatchesPane &&
    narrowLoading.horizontallyCentered &&
    narrowLoading.verticallyCentered &&
    narrowLoading.clearsInspector &&
    !narrowLoading.inspectorPresent,
  'the stacked layout centers the dialog over the editor pane with no inspector',
  JSON.stringify(narrowLoading)
)
await send('Emulation.clearDeviceMetricsOverride')
await sleep(150)

await evaluate(`document.querySelector('main header button[aria-haspopup="menu"]')?.click()`)
await waitFor(
  `Boolean(document.querySelector('main header [role="menu"]'))`,
  'the document menu opens during review',
  2000
)
const blockedActions = await evaluate<{
  readOnly: boolean
  newDisabled: boolean
  headerPrimary: boolean
  overlayCancel: string
}>(`(() => {
  const items = [...document.querySelectorAll('main header [role="menu"] [role="menuitem"]')];
  const newItem = items.find((entry) => (entry.innerText || '').includes('新文档'));
  const overlayCancel = document.querySelector('[data-review-dialog] button');
  return {
    readOnly: items.some(
      (entry) =>
        entry.getAttribute('aria-disabled') === 'true' && (entry.innerText || '').includes('只读')
    ),
    newDisabled: Boolean(newItem && newItem.hasAttribute('disabled')),
    headerPrimary: Boolean(document.querySelector('main header [data-primary-action]')),
    overlayCancel: (overlayCancel?.innerText || '').trim()
  };
})()`)
check(blockedActions.readOnly, 'the document menu marks the review as read-only')
check(blockedActions.newDisabled, 'New document is disabled during review')
check(!blockedActions.headerPrimary, 'the docbar carries no primary action during review')
check(
  blockedActions.overlayCancel === '取消',
  'Cancel lives in the run overlay as the only cancel control',
  JSON.stringify(blockedActions.overlayCancel)
)
await checkMenuRows('every row in the More actions menu carries an icon', ['只读', '新文档'])
await evaluate(
  `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`
)
feedbackDelayMs = 0
await waitFor(
  `Boolean(document.querySelector('main .review-mark[data-issue-id]'))`,
  'review opens after the run settles',
  20_000
)
check(
  (await evaluate<string | null>(
    `document.querySelector('main header button[data-mode="correctness"]')?.getAttribute('aria-pressed')`
  )) === 'true',
  'the settled check owns the correctness workspace'
)
await openChromeMenu()
await waitFor(
  `Boolean(document.querySelector('main header [role="menu"][aria-label="更多操作"]'))`,
  'the document menu opens after the settle',
  2000
)
await checkMenuRows('every reviewed-document menu row carries an icon', ['v1', '新文档'])
check(
  (await menuRowReport()).hasVersionMenu,
  'the reviewed-document menu nests the version selector as an icon row'
)
const openedVersionMenu = await evaluate<boolean>(`(() => {
  const trigger = [...document.querySelectorAll('main header button[aria-label^="版本 "]')].find(
    (entry) => !entry.closest('[role="menu"]')
  );
  if (!trigger) return false;
  trigger.click();
  return true;
})()`)
check(openedVersionMenu, 'the version selector opens from the doc bar')
await waitFor(
  `Boolean(document.querySelector('main header [role="menu"][aria-label="版本"]'))`,
  'the version menu opens',
  2000
)
check(
  (await scrollbarStripWidth(
    `document.querySelector('main header [role="menu"][aria-label="版本"]')`,
    true
  )) === 6,
  'the version menu keeps the slim 6px thumb'
)
const versionRowIcons = await evaluate<{ rows: number; missing: string[] }>(`(() => {
  const rows = [
    ...document.querySelectorAll(
      'main header [role="menu"][aria-label="版本"] [role="menuitemradio"]'
    )
  ];
  return {
    rows: rows.length,
    missing: rows
      .filter((entry) => !entry.querySelector('svg[aria-hidden="true"]'))
      .map((entry) => (entry.innerText || '').trim())
  };
})()`)
check(
  versionRowIcons.rows > 0 && versionRowIcons.missing.length === 0,
  'every nested version choice carries an icon',
  JSON.stringify(versionRowIcons)
)
await evaluate(
  `[...document.querySelectorAll('main header button[aria-label^="版本 "]')].find((entry) => !entry.closest('[role="menu"]'))?.click()`
)
await evaluate(`document.querySelector('main header')?.click()`)
check(feedbackCalls === 1, 'one paid feedback call made the report')
await narrowShot('studio-topbar-review-narrow')
check(
  await evaluate<boolean>(`!document.querySelector('main [data-footer="writing"]')`),
  'review mode hides the writing count footer'
)

const reviewNumbers = await evaluate<{
  marks: number
  numbers: number
  texts: string[]
  hidden: boolean
  userSelect: string
  verticalAlign: string
  last: boolean
} | null>(`(() => {
  const marks = [...document.querySelectorAll('.review-mark[data-issue-id]')];
  const numbers = [...document.querySelectorAll('.review-mark-number')];
  if (marks.length === 0 || numbers.length === 0) return null;
  const style = getComputedStyle(numbers[0]);
  return {
    marks: marks.length,
    numbers: numbers.length,
    texts: numbers.map((number) => (number.textContent || '').trim()),
    hidden: numbers.every((number) => number.getAttribute('aria-hidden') === 'true'),
    userSelect: style.userSelect || style.webkitUserSelect,
    verticalAlign: style.verticalAlign,
    last: marks.every((mark) => mark.lastElementChild?.classList.contains('review-mark-number'))
  };
})()`)
check(
  reviewNumbers !== null &&
    reviewNumbers.numbers === reviewNumbers.marks &&
    reviewNumbers.texts.join(',') === '01' &&
    reviewNumbers.hidden &&
    reviewNumbers.userSelect === 'none' &&
    reviewNumbers.verticalAlign === 'super' &&
    reviewNumbers.last,
  'every review mark carries exactly one raised, decorative 01 superscript',
  JSON.stringify(reviewNumbers)
)

await send('Emulation.setEmulatedMedia', {
  media: 'screen',
  features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
})
const selectionGeometry = `(() => {
  const mark = document.querySelector('button.review-mark[data-issue-id]');
  const card = document.querySelector('aside button[data-issue-id]');
  if (!mark || !card) return null;
  const geometry = (element, container) => {
    const rect = element.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      selected: element.getAttribute('data-active') === 'true',
      inside: rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1,
      centered: Math.abs((rect.top + rect.bottom) / 2 - (bounds.top + bounds.bottom) / 2) <= 2,
      hittable: hit === element || element.contains(hit)
    };
  };
  return {
    mark: geometry(mark, mark.closest('section')),
    card: geometry(card, card.closest('div.overflow-y-auto'))
  };
})()`
check(
  await evaluate<boolean>(`(() => {
    const card = document.querySelector('aside button[data-issue-id]');
    if (!card) return false;
    card.click();
    return true;
  })()`),
  'report card is clickable'
)
await sleep(200)
const fromCard = await evaluate<{
  mark: { selected: boolean; inside: boolean; hittable: boolean }
  card: { selected: boolean; inside: boolean; centered: boolean }
} | null>(selectionGeometry)
check(
  fromCard?.card.selected === true &&
    fromCard.card.inside &&
    fromCard.mark.selected === true &&
    fromCard.mark.inside &&
    fromCard.mark.hittable,
  'clicking a card selects it and centers a visible editor mark',
  JSON.stringify(fromCard)
)
check(
  await evaluate<boolean>(`(() => {
    const mark = document.querySelector('button.review-mark[data-issue-id]');
    if (!mark) return false;
    mark.click();
    return true;
  })()`),
  'editor mark is clickable'
)
await sleep(200)
const fromMark = await evaluate<{
  mark: { selected: boolean; inside: boolean; centered: boolean }
  card: { selected: boolean; inside: boolean; hittable: boolean }
} | null>(selectionGeometry)
check(
  fromMark?.mark.selected === true &&
    fromMark.mark.inside &&
    fromMark.card.selected === true &&
    fromMark.card.inside &&
    fromMark.card.hittable,
  'clicking a mark centers it and selects a visible report card',
  JSON.stringify(fromMark)
)
await send('Emulation.setEmulatedMedia', {
  media: 'screen',
  features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }]
})

const backToWriting = await evaluate<boolean>(`(() => {
  const button = document.querySelector('main header button[data-mode="writing"]');
  if (!button || button.disabled) return false;
  button.click();
  return true;
})()`)
check(backToWriting, 'the 写作 tab returns to the live editor')
await waitFor(`Boolean(document.querySelector('.tiptap'))`, 'writing editor returns')
await sleep(200)
check(
  await evaluate<boolean>(`Boolean(document.activeElement?.closest('.doc-editor'))`),
  'back to writing places the caret in the editor',
  await evaluate<string>(`document.activeElement?.tagName ?? ''`)
)
check(
  await evaluate<boolean>(`(() => {
    const writing = document.querySelector('main [data-footer="writing"]');
    const rail = document.querySelector('aside [data-footer="rail"]');
    if (!writing || !rail) return false;
    const a = writing.getBoundingClientRect();
    const b = rail.getBoundingClientRect();
    return Math.abs(a.bottom - b.bottom) <= 1 && Math.abs(a.height - b.height) <= 1;
  })()`),
  'the footers stay aligned in writing mode with a saved report'
)
check(
  await evaluate<boolean>(`(() => {
    const footer = document.querySelector('main [data-footer="writing"]');
    return Boolean(footer?.querySelector('[data-primary-action]')) && !document.querySelector('main aside');
  })()`),
  'Writing shows its own footer actions instead of the report inspector'
)

const reopenedReport = await evaluate<boolean>(`(() => {
  const button = document.querySelector('main header button[data-mode="correctness"]');
  if (!button || button.disabled) return false;
  button.click();
  return true;
})()`)
check(reopenedReport, '检查错误 reopens the saved report from Writing')
await waitFor(
  `Boolean(document.querySelector('main .review-mark[data-issue-id]'))`,
  'the saved snapshot reopens'
)
check(feedbackCalls === 1, 'reopening the saved report makes no feedback call')

const askClicked = await evaluate<boolean>(`(() => {
  const button = [...document.querySelectorAll('main aside button')].find(
    (entry) => (entry.innerText || '').trim() === '追问'
  );
  if (!button) return false;
  button.click();
  return true;
})()`)
check(askClicked, 'Ask opens the saved follow-up thread')
await waitFor(
  `Boolean(document.querySelector('main aside textarea[aria-label="针对这一条继续提问"]'))`,
  'the follow-up composer appears below the explanation'
)
const filledQuestion = await evaluate<boolean>(`(() => {
  const textarea = document.querySelector('main aside textarea[aria-label="针对这一条继续提问"]');
  if (!textarea) return false;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  setter?.call(textarea, '为什么这里用 term？');
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`)
await sleep(120)
const asked =
  filledQuestion &&
  (await evaluate<boolean>(`(() => {
    const button = [...document.querySelectorAll('main aside button')].find(
      (entry) => (entry.innerText || '').trim() === '发送'
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`))
check(asked, 'a follow-up question can be sent')
const discussionAnswered = await waitFor(
  `(document.querySelector('main aside')?.innerText || '').includes('因为 last weekend 指过去的时间。')`,
  'the saved answer appears in the thread',
  20_000
)
check(discussionAnswered, 'the follow-up answer renders in the saved thread')
check(discussionCalls === 1, 'one discussion call answered the follow-up')
check(
  await evaluate<boolean>(`(async () => {
    const documents = await window.sema.documents.list('p1');
    const selected = documents.find((document) => document.meta.title === ${JSON.stringify(blankTitle)});
    if (!selected) return false;
    const document = await window.sema.documents.get('p1', selected.id);
    const version = document.versions.at(-1);
    return Object.values(version?.discussions ?? {}).some((thread) => {
      const roles = thread.messages.map((message) => message.role);
      return (
        roles.join(',') === 'user,assistant' &&
        thread.messages[0]?.text === '为什么这里用 term？'
      );
    });
  })()`),
  'the follow-up thread persists on the reviewed version'
)

const versionProvenance = await evaluate<boolean>(`(async () => {
  const documents = await window.sema.documents.list('p1');
  const selected = documents.find(
    (document) => document.meta.title === ${JSON.stringify(blankTitle)}
  );
  if (!selected) return false;
  const document = await window.sema.documents.get('p1', selected.id);
  const version = document.versions.at(-1);
  return version?.model === 'test-model' && version?.effort === 'high';
})()`)
check(versionProvenance, 'the settled version records the app-wide model and effort')

// A review started before navigating away settles under its own run id. The
// report rehydrates when the writing surface returns, with no second call.
check(
  await evaluate<boolean>(`(() => {
    const button = document.querySelector('main header button[data-mode="writing"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`),
  '写作 is available before the rehydration run'
)
await waitFor(`Boolean(document.querySelector('.tiptap'))`, 'the editor returns before rehydration')
check(
  await pasteIntoEditor(' newword'),
  'the draft changes before the second review so it is not a reuse'
)
await sleep(200)
feedbackDelayMs = 1200
check(
  await evaluate<boolean>(`(() => {
    const button = document.querySelector('main [data-primary-action]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`),
  'a second review starts from the writing footer before leaving the surface'
)
await evaluate(`document.querySelector('aside nav button[data-surface="journal"]')?.click()`)
await waitFor(
  `Boolean(document.querySelector('main input[type="search"]'))`,
  'the journal opens mid-review',
  4000
)
feedbackDelayMs = 0
await waitFor(
  `(() => {
    const notice = [...document.querySelectorAll('[role="status"]')].find((entry) =>
      (entry.innerText || '').includes('批改已完成')
    );
    return Boolean(notice && [...(notice?.querySelectorAll('button') ?? [])].some(
      (button) => (button.innerText || '').trim() === '查看写作'
    ));
  })()`,
  'an off-surface review notice offers View Writing',
  20_000
)
check(
  feedbackCalls === 2,
  'the second review made exactly one feedback call',
  String(feedbackCalls)
)
check(
  await evaluate<boolean>(`(() => {
    const notice = [...document.querySelectorAll('[role="status"]')].find((entry) =>
      (entry.innerText || '').includes('批改已完成')
    );
    const button = [...(notice?.querySelectorAll('button') ?? [])].find(
      (entry) => (entry.innerText || '').trim() === '查看写作'
    );
    if (!button) return false;
    button.click();
    return true;
  })()`),
  'the View Writing action returns to the settled review'
)
await waitFor(
  `Boolean(document.querySelector('.tiptap'))`,
  'Writing returns after the notice',
  12_000
)
check(
  await evaluate<boolean>(`(() => {
    const button = document.querySelector('main header button[data-mode="correctness"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`),
  '检查错误 opens the rehydrated review from Writing'
)
await waitFor(
  `Boolean(document.querySelector('main .review-mark[data-issue-id]'))`,
  'the rehydrated review shows its marked snapshot',
  12_000
)
check(feedbackCalls === 2, 'rehydration makes no further feedback call', String(feedbackCalls))

// A clean correctness run in foreground Writing celebrates over the workspace.
// The view must start below the doc bar, sit right of the rail, span the full
// writing surface through the status-bar row, stay opaque, add no scrollbar,
// and dismiss itself on its own three-second timer.
check(
  await evaluate<boolean>(`(() => {
    const button = document.querySelector('main header button[data-mode="writing"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`),
  '写作 is available before the clean check'
)
await waitFor(
  `Boolean(document.querySelector('.tiptap'))`,
  'the editor returns before the clean check'
)
check(
  await replaceEditorText(cleanDraft),
  'the clean draft replaces the reviewed text so no prior issue quote survives'
)
check(
  await evaluate<boolean>(`(() => {
    const text = document.querySelector('.tiptap')?.innerText ?? '';
    return text.includes('walked') && !text.includes('word');
  })()`),
  'the clean draft no longer carries the previous issue quote'
)
await sleep(200)
const cleanStatusBar = await evaluate<{ top: number; bottom: number } | null>(`(() => {
  const bar = document.querySelector('main [data-footer="writing"]');
  if (!bar) return null;
  const rect = bar.getBoundingClientRect();
  return { top: rect.top, bottom: rect.bottom };
})()`)
check(
  cleanStatusBar !== null,
  'the clean check starts with the writing status bar above the bottom rule'
)
zeroIssueFeedback = true
check(
  await evaluate<boolean>(`(() => {
    const button = document.querySelector('main [data-primary-action]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`),
  'the clean check starts from the writing footer'
)
const congratsMounted = await waitFor(
  `Boolean(document.querySelector('[data-congrats-view]'))`,
  'the clean check mounts the congrats view',
  6000
)
check(congratsMounted, 'a zero-issue feedback run shows the congrats view')
const congratsSeenAt = Date.now()

interface CongratsReport {
  text: string
  belowTopBar: boolean
  rightOfRail: boolean
  spansWorkspace: boolean
  coversStatusBar: boolean
  opaque: boolean
  noOwnScroll: boolean
}

const congrats = await evaluate<CongratsReport | null>(`(() => {
  const view = document.querySelector('[data-congrats-view]');
  const rail = document.querySelector('aside[data-rail]');
  const main = document.querySelector('main');
  const header = document.querySelector('main header');
  const railFooter = document.querySelector('aside [data-footer="rail"]');
  if (!view || !rail || !main || !header || !railFooter) return null;
  const box = view.getBoundingClientRect();
  const mainBox = main.getBoundingClientRect();
  const headerBox = header.getBoundingClientRect();
  const railBox = rail.getBoundingClientRect();
  const railFooterBox = railFooter.getBoundingClientRect();
  const style = getComputedStyle(view);
  return {
    text: view.innerText || '',
    belowTopBar: Math.abs(box.top - headerBox.bottom) <= 1,
    rightOfRail: Math.abs(box.left - mainBox.left) <= 1 && box.left >= railBox.right - 1,
    spansWorkspace:
      Math.abs(box.left - mainBox.left) <= 1 && Math.abs(box.right - mainBox.right) <= 1,
    coversStatusBar:
      Math.abs(box.bottom - ${cleanStatusBar?.bottom ?? -1}) <= 1 &&
      Math.abs(box.bottom - railFooterBox.bottom) <= 1 &&
      box.top <= ${cleanStatusBar?.top ?? -1},
    opaque: style.backgroundColor.startsWith('rgb('),
    noOwnScroll:
      style.overflow === 'hidden' &&
      view.scrollHeight <= view.clientHeight &&
      view.scrollWidth <= view.clientWidth
  };
})()`)
check(
  congrats !== null &&
    congrats.text.includes('没有发现问题') &&
    congrats.text.includes('这篇检查通过，继续写下去。'),
  'the congrats view carries the clean-check copy'
)
check(congrats !== null && congrats.belowTopBar, 'the congrats view starts below the doc bar')
check(congrats !== null && congrats.rightOfRail, 'the congrats view stays right of the rail')
check(congrats !== null && congrats.spansWorkspace, 'the congrats view spans the writing workspace')
check(
  congrats !== null && congrats.coversStatusBar,
  'the congrats view covers the writing status-bar row'
)
check(congrats !== null && congrats.opaque, 'the congrats view is opaque')
check(congrats !== null && congrats.noOwnScroll, 'the congrats view adds no scroll container')
await checkDocumentDoesNotScroll('congrats overlay')
await sleep(1500)
check(
  await evaluate<boolean>(`Boolean(document.querySelector('[data-congrats-view]'))`),
  'the congrats view stays for its full three-second beat'
)
const congratsDismissed = await waitFor(
  `!document.querySelector('[data-congrats-view]')`,
  'the congrats view dismisses itself',
  5000
)
const congratsElapsedMs = Date.now() - congratsSeenAt
check(
  congratsDismissed && congratsElapsedMs >= 2500 && congratsElapsedMs <= 4500,
  'the congrats view auto-dismisses on its three-second timer',
  `${congratsElapsedMs}ms`
)
zeroIssueFeedback = false
check(feedbackCalls === 3, 'the clean check made exactly one feedback call', String(feedbackCalls))
check(
  await evaluate<boolean>(`(async () => {
    const documents = await window.sema.documents.list('p1');
    const selected = documents.find((document) => document.meta.title === ${JSON.stringify(blankTitle)});
    if (!selected) return false;
    const document = await window.sema.documents.get('p1', selected.id);
    return document.versions.at(-1)?.issues.length === 0;
  })()`),
  'the clean check stored a zero-issue report'
)

await screenshot('studio')
ws.close()
feedbackServer.close()
process.exitCode = failures.length > 0 ? 1 : 0
