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
let feedbackCalls = 0
let discussionCalls = 0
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
    const body = Buffer.concat(chunks).toString('utf8')
    const discussion = body.includes("Learner's new question")
    if (discussion) discussionCalls += 1
    else feedbackCalls += 1
    const output = discussion ? discussionOutput : feedbackOutput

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
    const text = footer.innerText || '';
    return (
      footer.querySelectorAll('button, input, [role="listbox"]').length === 0 &&
      /\\d/.test(text)
    );
  })()`),
  'the writing footer shows only the count, with no model or effort controls'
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
  `[...document.querySelectorAll('main header button')].some(
    (entry) => (entry.innerText || '').trim() === '获取反馈' && !entry.disabled
  )`,
  'the feedback action becomes ready after reload'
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
check(feedbackCalls === 1, 'one paid feedback call made the report')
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
  await evaluate<boolean>(
    `(document.querySelector('main aside')?.innerText || '').includes('用词')`
  ),
  'back to writing keeps the report in the inspector'
)

const viewFeedbackClicked = await evaluate<boolean>(`(() => {
  const button = [...document.querySelectorAll('button')].find(
    (entry) => (entry.innerText || '').trim() === '查看反馈'
  );
  if (!button) return false;
  button.click();
  return true;
})()`)
check(viewFeedbackClicked, 'View feedback is available after Back to writing')
await waitFor(
  `[...document.querySelectorAll('button')].some(
    (button) => (button.innerText || '').trim() === '回到写作'
  )`,
  'the saved snapshot reopens'
)
check(feedbackCalls === 1, 'View feedback restores the report with zero feedback calls')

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

await screenshot('studio')
ws.close()
feedbackServer.close()
process.exitCode = failures.length > 0 ? 1 : 0
