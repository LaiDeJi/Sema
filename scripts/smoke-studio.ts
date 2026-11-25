import { createServer } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const endpoint = process.env.CDP ?? 'http://127.0.0.1:9341'
const mockPort = Number(process.env.SEMA_FEEDBACK_MOCK_PORT ?? 11435)
const feedbackOutput = JSON.stringify({
  issues: [],
  summaryL1: '整体清楚。',
  estimatedLevel: 'B1'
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
  request.resume()
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive'
  })
  const send = (delta: Record<string, unknown>, finishReason: string | null = null): void => {
    response.write(
      `data: ${JSON.stringify({
        id: 'chatcmpl-feedback',
        object: 'chat.completion.chunk',
        created: 0,
        model: 'mock-model',
        choices: [{ index: 0, delta, finish_reason: finishReason }]
      })}\n\n`
    )
  }
  send({ role: 'assistant' })
  for (let index = 0; index < feedbackOutput.length; index += 16) {
    send({ content: feedbackOutput.slice(index, index + 16) })
  }
  send({}, 'stop')
  response.write('data: [DONE]\n\n')
  response.end()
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

async function screenshot(name: string): Promise<void> {
  const result = await send<ScreenshotResponse>('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(outDir, `${name}.png`), Buffer.from(result.data, 'base64'))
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

async function pressEnter(shift = false): Promise<void> {
  const modifiers = shift ? 8 : 0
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
  afterPlain.paragraphs === beforePlain.paragraphs + 1,
  'the next plain Enter still starts a paragraph',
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
  afterShift.breaks === beforeShift.breaks + 1,
  'a plain Shift+Enter still inserts a hard break',
  JSON.stringify({ beforeShift, afterShift })
)

const railJournal = await evaluate<boolean>(`(() => {
  const buttons = [...document.querySelectorAll('aside nav button')];
  const button = buttons[2];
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
await sleep(180)
check(
  (await evaluate<string | null>(`window.__semaScrollTest.getAttribute('data-scroll-edge')`)) ===
    'top',
  'the scrollbar is hidden at the top'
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
  'the scrollbar appears in the middle'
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
  'the scrollbar is hidden at the bottom'
)

const railHistory = await evaluate<boolean>(`(() => {
  const buttons = [...document.querySelectorAll('aside nav button')];
  const button = buttons[1];
  if (!button) return false;
  button.click();
  return true;
})()`)
check(railHistory, 'history rail item is available')
await waitFor(`Boolean(document.querySelector('main h1'))`, 'history surface mounts')

const railWriting = await evaluate<boolean>(`(() => {
  const button = document.querySelector('aside nav button');
  if (!button) return false;
  button.click();
  return true;
})()`)
check(railWriting, 'writing rail item is available')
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

const startedFeedback = await evaluate<boolean>(`(() => {
  const button = [...document.querySelectorAll('main header button')].find(
    (entry) => (entry.innerText || '').trim() === '获取反馈'
  );
  if (!button || button.disabled) return false;
  button.click();
  return true;
})()`)
check(startedFeedback, 'feedback starts from the full draft')
await waitFor(
  `[...document.querySelectorAll('button')].some(
    (button) => (button.innerText || '').trim() === '回到写作'
  )`,
  'review opens after the run settles',
  20_000
)

const backToWriting = await evaluate<boolean>(`(() => {
  const button = [...document.querySelectorAll('button')].find(
    (entry) => (entry.innerText || '').trim() === '回到写作'
  );
  if (!button) return false;
  button.click();
  return true;
})()`)
check(backToWriting, 'back to writing is available')
await waitFor(`Boolean(document.querySelector('.tiptap'))`, 'writing editor returns')
await sleep(200)
check(
  await evaluate<boolean>(`Boolean(document.activeElement?.closest('.doc-editor'))`),
  'back to writing places the caret in the editor',
  await evaluate<string>(`document.activeElement?.tagName ?? ''`)
)

await screenshot('studio')
ws.close()
feedbackServer.close()
process.exitCode = failures.length > 0 ? 1 : 0
