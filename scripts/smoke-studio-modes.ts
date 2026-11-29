import { createServer } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Real Electron/CDP smoke for the writing-page workspace switch.
 *
 * Expects a seeded profile (`scripts/smoke-seed.ts`) and the app running with
 * CDP. The seeded `A Late Latte` draft already has saved correctness reports
 * and no refinement, which covers both saved-result and no-result switching.
 * A fresh draft at the end covers an empty correctness workspace.
 *
 * It checks:
 *   - 目标水平示范 with no saved result stays selected and shows its empty panel;
 *   - clicking the same empty mode again keeps that panel and makes no call;
 *   - 检查错误 from that panel opens the saved report, not Writing;
 *   - 写作 remembers the report and clicking the mode again reopens it;
 *   - a saved refinement reopens the same way after 写作 (the reported bug);
 *   - a short 100-to-38 word refinement fails as unusable and writes no version;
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
let refinementCalls = 0
/** Delay the next response so the live-run lock is observable. */
let feedbackDelayMs = 0
/** The next refinement returns a short, invalid model to exercise the guard. */
let shortRefinement = false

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
const refinementOutput = JSON.stringify({
  refinedText: fullDraftWords.join(' '),
  notesL1: ['第一条教学提示。', '第二条教学提示。', '第三条教学提示。']
})
const shortRefinementOutput = JSON.stringify({
  refinedText: Array.from({ length: 38 }, () => 'short').join(' '),
  notesL1: ['第一条教学提示。', '第二条教学提示。', '第三条教学提示。']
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
      const refinement = body.includes('refinedText')
      if (refinement) refinementCalls += 1
      else correctnessCalls += 1
      const short = refinement && shortRefinement
      if (short) shortRefinement = false
      const output = refinement
        ? short
          ? shortRefinementOutput
          : refinementOutput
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
            id: refinement ? 'chatcmpl-refinement' : 'chatcmpl-correctness',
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

async function clickMode(mode: 'writing' | 'correctness' | 'refinement'): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const button = document.querySelector('main header button[data-mode="${mode}"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
}

async function modePressed(mode: 'writing' | 'correctness' | 'refinement'): Promise<boolean> {
  return evaluate<boolean>(
    `document.querySelector('main header button[data-mode="${mode}"]')?.getAttribute('aria-pressed') === 'true'`
  )
}

async function emptyPanel(mode: 'correctness' | 'refinement'): Promise<boolean> {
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
    const button = document.querySelector('main header [data-primary-action]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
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

async function refinementReportOpen(): Promise<boolean> {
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
check(correctnessCalls === 0 && refinementCalls === 0, 'no call is made on open')

// No-result switching on a document that has correctness reports only.
check(await clickMode('refinement'), 'the 目标水平示范 tab is clickable')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="refinement"]'))`,
    'the empty refinement panel opens'
  ),
  'a mode with no saved result shows its empty panel'
)
check(await modePressed('refinement'), 'the empty refinement workspace stays selected')
check(!(await modePressed('writing')), 'Writing is no longer the active workspace')
check(!(await editorOpen()), 'the empty refinement workspace does not show the live editor')
check(
  await evaluate<boolean>(
    `(document.querySelector('main [data-review-empty="refinement"]')?.innerText || '').includes('还没有目标水平示范')`
  ),
  'the empty panel explains which result is missing'
)
check(correctnessCalls === 0 && refinementCalls === 0, 'selecting a mode starts no model call')
await screenshot('studio-modes-refinement-empty')

check(await clickMode('refinement'), 'the selected empty mode tab is clickable again')
await sleep(150)
check(await emptyPanel('refinement'), 'clicking the same empty mode keeps its panel')

// Saved-result switching: correctness opens without a call.
check(await clickMode('correctness'), 'the 检查错误 tab is clickable from empty refinement')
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

check(await clickMode('refinement'), '目标水平示范 is clickable from the saved report')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="refinement"]'))`,
    'empty refinement opens from the saved report'
  ),
  'a mode with no saved result replaces the other mode’s report'
)
check(
  !(await correctnessReportOpen()),
  'the correctness report is not left floating under another mode'
)
check(correctnessCalls === 0 && refinementCalls === 0, 'mode switching itself starts no call')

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

// Saved refinement: the exact reported path is 写作 followed by reopening the mode.
check(await clickMode('refinement'), '目标水平示范 is clickable from the correctness report')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="refinement"]'))`,
    'the empty refinement panel returns'
  ),
  'refinement still has no saved result'
)
feedbackDelayMs = 1200
check(await clickEmptyPanelAction(), 'the empty refinement panel starts the explicit generation')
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
    'the refinement report settles',
    20_000
  ),
  'the refinement report opens after generation'
)
feedbackDelayMs = 0
check(refinementCalls === 1, 'one explicit generation made one refinement call')
check(correctnessCalls === 0, 'generation made no correctness call')
check(await modePressed('refinement'), 'the settled refinement owns the workspace')
check(
  await evaluate<boolean>(
    `[...document.querySelectorAll('main header button')].some(
      (button) => (button.innerText || '').trim() === '重新生成示范'
    )`
  ),
  'the docbar offers another goal-level model after a saved refinement'
)
await screenshot('studio-modes-refinement-report')

check(await clickMode('writing'), '写作 is clickable from the saved refinement')
check(
  await waitFor(`Boolean(document.querySelector('.tiptap'))`, 'the editor returns from refinement'),
  '写作 returns to the editor'
)
check(await clickMode('refinement'), 'the remembered 目标水平示范 tab is clickable')
check(
  await waitFor(
    `Boolean(document.querySelector('main section[aria-label="目标水平示范（只读）"]'))`,
    'the remembered refinement reopens'
  ),
  'clicking the remembered refinement reopens its saved result'
)
check(await modePressed('refinement'), 'the reopened refinement owns the workspace')
check(
  correctnessCalls === 0 && refinementCalls === 1,
  'reopening the refinement makes no model call'
)
check(
  await refinementReportOpen(),
  'the reopened refinement shows its two columns and teaching notes'
)

// The next explicit generation returns a short model. The validator must fail
// it before saving, so the saved refinement count does not change.
const refinementVersionsBefore = await evaluate<number>(`(async () => {
  const document = await window.sema.documents.get('p1', ${JSON.stringify(seededDocumentId)});
  return document.versions.filter((version) => version.mode === 'refinement').length;
})()`)
shortRefinement = true
feedbackDelayMs = 1200
check(await clickPrimaryAction(), '重新生成示范 starts the explicit refinement action')
check(
  await waitFor(
    `Boolean(document.querySelector('[data-readonly="true"][aria-busy="true"]'))`,
    'the short refinement opens the live-run surface',
    6000
  ),
  'the short refinement run shows the live-run loading state'
)
check(
  await waitFor(
    `(document.querySelector('main')?.innerText || '').includes('反馈内容不可用')`,
    'the short refinement fails as unusable',
    20_000
  ),
  'a 100-to-38 word refinement is rejected instead of stored'
)
check(await failureVisible(), 'the refinement failure shows its own notice')
feedbackDelayMs = 0
const refinementVersionsAfter = await evaluate<number>(`(async () => {
  const document = await window.sema.documents.get('p1', ${JSON.stringify(seededDocumentId)});
  return document.versions.filter((version) => version.mode === 'refinement').length;
})()`)
check(
  refinementVersionsAfter === refinementVersionsBefore,
  'the rejected short refinement wrote no version',
  `${refinementVersionsBefore} -> ${refinementVersionsAfter}`
)
check(refinementCalls === 2, 'the short-output case made one more refinement call')
shortRefinement = false

check(await clickMode('refinement'), 'the open refinement tab is clickable again')
check(await refinementReportOpen(), 'clicking the open refinement keeps its report')

check(await clickMode('correctness'), '检查错误 is clickable from the saved refinement')
check(
  await waitFor(
    `Boolean(document.querySelector('main .review-mark[data-issue-id]'))`,
    'the saved correctness report reopens from refinement'
  ),
  'saved results switch between modes without a new call'
)
check(
  refinementCalls === 2 && correctnessCalls === 0,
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

check(await clickMode('refinement'), '目标水平示范 is clickable on the fresh draft')
check(
  await waitFor(
    `Boolean(document.querySelector('main [data-review-empty="refinement"]'))`,
    'the fresh draft’s empty refinement panel opens'
  ),
  'a fresh draft shows the empty refinement panel'
)
check(await clickMode('correctness'), '检查错误 is clickable from the fresh empty refinement')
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
check(correctnessCalls === 0 && refinementCalls === 2, 'the fresh-document switch makes no call')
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

await screenshot('studio-modes-final')
ws.close()
feedbackServer.close()
process.exitCode = failures.length > 0 ? 1 : 0
