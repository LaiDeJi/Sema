import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Electron smoke for #29 (level impressions, one-step suggestion).
 *
 * Seed with `node scripts/seed-level-impressions.mjs <SEMA_USER_DATA>`, start
 * the built app with CDP, then:
 *
 *   SEMA_USER_DATA=<dir> CDP=http://127.0.0.1:9339 \
 *     node scripts/smoke-level-impressions.mjs
 *
 * Covers: six impressions -> suggestion; zero-issue reviews still count; apply
 * and undo through profile:update only (the journal file is byte-identical);
 * 先不改 stores { at, framework, level } and 重新查看 clears it; the rail and
 * current level refresh; four impressions show 再积累 2 次; JLPT and CEFR
 * evidence never mix; the 14-day span blocks a suggestion.
 */
const userData = process.env.SEMA_USER_DATA
if (!userData) throw new Error('SEMA_USER_DATA is required')
const endpoint = process.env.CDP ?? 'http://127.0.0.1:9339'
const outDir =
  process.env.SHOT_DIR ?? '/var/folders/xw/b_24d3sx7bv18t2cfd2sr5sr0000gn/T/opencode/t29-shots'
await mkdir(outDir, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
setTimeout(() => {
  console.error('smoke timed out')
  process.exit(1)
}, 150_000)
const failures = []
function check(condition, label, detail = '') {
  if (condition) console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`)
  else {
    failures.push(label)
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function listTargets() {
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

const target = await listTargets()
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
      // The page may still be booting.
    }
    if (Date.now() - started > timeout) {
      check(false, label, `timed out after ${timeout}ms`)
      return false
    }
    await sleep(80)
  }
}

const mainTextExpr = `document.querySelector('main')?.innerText ?? ''`
const railTextExpr = `document.querySelector('aside')?.innerText ?? ''`
const buttonTextExpr = `[...document.querySelectorAll('button')].map((entry) => (entry.innerText || '').trim())`
const filledSlotsExpr = `document.querySelectorAll('[data-level-slot="filled"]').length`

function waitText(text, label, timeout = 15_000) {
  return waitFor(`${mainTextExpr}.includes(${JSON.stringify(text)})`, label, timeout)
}

function waitButton(text, label, timeout = 15_000) {
  return waitFor(`${buttonTextExpr}.includes(${JSON.stringify(text)})`, label, timeout)
}

async function mainText() {
  return evaluate(mainTextExpr)
}

function clickText(text) {
  return evaluate(`(() => {
    const wanted = ${JSON.stringify(text)};
    const buttons = [...document.querySelectorAll('button')];
    const element =
      buttons.find((entry) => (entry.innerText || '').trim() === wanted) ??
      buttons.find((entry) => (entry.innerText || '').includes(wanted));
    if (!element) return false;
    element.click();
    return true;
  })()`)
}

function hasButton(text) {
  return evaluate(`${buttonTextExpr}.includes(${JSON.stringify(text)})`)
}

function filledSlots() {
  return evaluate(`document.querySelectorAll('[data-level-slot="filled"]').length`)
}

function emptySlots() {
  return evaluate(`document.querySelectorAll('[data-level-slot="empty"]').length`)
}

async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(outDir, `${name}.png`), Buffer.from(result.data, 'base64'))
}

function profileFile(id) {
  return join(userData, 'profiles', id, 'settings.json')
}

async function readProfile(id) {
  return JSON.parse(await readFile(profileFile(id), 'utf8'))
}

/** Poll the profile file for a settled store write; IPC has already resolved. */
async function waitProfile(id, predicate, label, timeout = 5_000) {
  const started = Date.now()
  for (;;) {
    try {
      const profile = await readProfile(id)
      if (predicate(profile)) return profile
    } catch {
      // The file may be between rename states while the app writes it.
    }
    if (Date.now() - started > timeout) {
      check(false, label, `timed out after ${timeout}ms`)
      return null
    }
    await sleep(80)
  }
}

function journalFile(id) {
  return join(userData, 'profiles', id, 'journal', 'events.jsonl')
}

async function switchProfile(name) {
  await evaluate(`(() => {
    const trigger = document.querySelector('aside button[aria-haspopup="dialog"]');
    if (trigger) trigger.click();
  })()`)
  await waitFor(`document.querySelector('[role="dialog"]') !== null`, 'profile popover opens')
  return evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return false;
    const row = [...dialog.querySelectorAll('button')].find((entry) =>
      (entry.innerText || '').includes(${JSON.stringify(name)})
    );
    if (!row) return false;
    row.click();
    return true;
  })()`)
}

try {
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 860,
    deviceScaleFactor: 1,
    mobile: false
  })

  await waitFor(
    `document.querySelector('aside') !== null && document.body.innerText.includes('错题本')`,
    'shell loaded',
    60_000
  )
  await clickText('错题本')
  await waitButton('改为 CEFR B2', 'six impressions show the suggestion')

  // p1: zero-issue reviews (six level events, no issue rows) still count, and
  // five of the six point at CEFR B2 over 24 days.
  const p1 = await mainText()
  check(p1.includes('0 条错题 · 6 次批改'), 'zero-issue reviews count', '0 issues · 6 reviews')
  check(p1.includes('你现在选的是 CEFR B1'), 'the current level is shown')
  check(
    p1.includes('最近 6 次批改里，有 5 次认为你到了 CEFR B2。你现在选的是 CEFR B1。'),
    'the evidence names five of six and the framework'
  )
  check(p1.includes('估算仅供参考，不会自动改动你的水平。'), 'the estimate is informative only')
  check(p1.includes('先不改'), 'the suggestion offers 先不改')
  check(!p1.includes('再积累'), 'no progress copy at six impressions')
  check((await filledSlots()) === 6, 'six evidence slots are filled')
  check(
    (await railTextExpr) !== null && (await evaluate(railTextExpr)).includes('· B1'),
    'rail shows B1'
  )

  const journalBefore = await readFile(journalFile('p1'), 'utf8')
  await screenshot('p1-suggestion')

  await clickText('改为 CEFR B2')
  await waitText('已改为 CEFR B2。', 'apply settles the level')
  check(
    (await waitProfile(
      'p1',
      (entry) => entry.level.level === 'B2',
      'apply writes the profile level'
    )) !== null,
    'apply writes the profile level'
  )
  check(
    await waitFor(`${railTextExpr}.includes('· B2')`, 'rail follows the applied level'),
    'rail follows the applied level'
  )
  check((await readFile(journalFile('p1'), 'utf8')) === journalBefore, 'apply rewrites no event')
  await screenshot('p1-applied')

  await clickText('撤销')
  await waitButton('改为 CEFR B2', 'undo restores the prior level')
  check(
    (await waitProfile('p1', (entry) => entry.level.level === 'B1', 'undo restores B1')) !== null,
    'undo restores B1'
  )
  check(
    await waitFor(`${railTextExpr}.includes('· B1')`, 'rail follows the undo'),
    'rail follows the undo'
  )
  check((await readFile(journalFile('p1'), 'utf8')) === journalBefore, 'undo rewrites no event')

  await clickText('先不改')
  await waitButton('重新查看', 'dismiss stores the suggestion state')
  const dismissal = (
    await waitProfile(
      'p1',
      (entry) => entry.levelSuggestionDismissal !== undefined,
      '先不改 writes { at, framework, level }'
    )
  )?.levelSuggestionDismissal
  check(
    dismissal?.framework === 'cefr' &&
      dismissal?.level === 'B2' &&
      typeof dismissal?.at === 'string',
    '先不改 writes { at, framework, level }',
    JSON.stringify(dismissal ?? null)
  )
  check((await readFile(journalFile('p1'), 'utf8')) === journalBefore, 'dismiss rewrites no event')
  await screenshot('p1-dismissed')

  await clickText('重新查看')
  await waitButton('改为 CEFR B2', '重新查看 clears the dismissal')
  check(
    (await waitProfile(
      'p1',
      (entry) => entry.levelSuggestionDismissal === undefined,
      '重新查看 removes the stored dismissal'
    )) !== null,
    '重新查看 removes the stored dismissal'
  )
  check((await readFile(journalFile('p1'), 'utf8')) === journalBefore, 'review rewrites no event')

  // p2: JLPT with four current-framework impressions; two CEFR events from an
  // older target must not fill the slots.
  await switchProfile('陳')
  await waitText('你现在选的是 JLPT N3', 'profile switch reloads the band')
  await waitFor(`${filledSlotsExpr} === 4`, 'only current-framework impressions fill slots')
  await waitText('再积累 2 次', 'four impressions show progress')
  check(!(await hasButton('改为 JLPT N2')), 'four impressions do not fire the rule')
  check((await filledSlots()) === 4, 'only current-framework impressions fill slots')
  check((await emptySlots()) === 2, 'two dashed slots remain')
  check(!(await mainText()).includes('CEFR'), 'CEFR evidence is excluded after the target change')
  check(
    await waitFor(`${railTextExpr}.includes('· N3')`, 'rail shows JLPT N3'),
    'rail shows JLPT N3'
  )
  await screenshot('p2-progress')

  // p3: stored 先不改 hides the card; 重新查看 brings it back.
  await switchProfile('佐藤')
  await waitText('已先不改。再有 5 次批改后，这条建议会重新出现。', 'stored dismissal is shown')
  await waitButton('重新查看', '重新查看 is available while dismissed')
  check(await hasButton('重新查看'), '重新查看 is available while dismissed')
  check(!(await hasButton('改为 CEFR B2')), 'a dismissed suggestion stays hidden')
  await clickText('重新查看')
  await waitButton('改为 CEFR B2', '重新查看 reveals the suggestion again')
  await screenshot('p3-review')

  // p4: six agreeing impressions inside five days never fire: the 14-day span
  // condition is part of the rule, not the evidence count.
  await switchProfile('短')
  await waitFor(`${railTextExpr}.includes('短')`, 'fourth profile loads')
  await waitFor(
    `${filledSlotsExpr} === 6 && !${buttonTextExpr}.includes('改为 CEFR B2')`,
    'span case settles without a suggestion'
  )
  check((await filledSlots()) === 6, 'span case still shows six impressions')
  check(!(await hasButton('改为 CEFR B2')), 'a five-day span fires no suggestion')
  check(!(await mainText()).includes('再积累'), 'no progress copy at six impressions')
  await screenshot('p4-span')

  check(failures.length === 0, 'all checks passed', `${failures.length} failures`)
  console.log(`\nScreenshots: ${outDir}`)
} finally {
  ws.close()
}

process.exit(failures.length > 0 ? 1 : 0)
