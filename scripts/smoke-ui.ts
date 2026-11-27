import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const endpoint = process.env.CDP ?? 'http://127.0.0.1:9333'
const outDir =
  process.env.SEMA_SMOKE_SHOTS ?? process.env.SHOT_DIR ?? join(tmpdir(), 'sema-smoke', 't22-shots')
await mkdir(outDir, { recursive: true })

const sleep = (ms: number): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, ms))

const failures: string[] = []
function check(condition: unknown, label: string, detail: string | undefined = ''): void {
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
  exceptionDetails?: {
    text?: string
    exception?: { description?: string }
  }
  result?: { value?: unknown }
}

interface ScreenshotResponse {
  data: string
}

interface MockModeResponse {
  mode: string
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
    await sleep(100)
  }
}

async function screenshot(name: string): Promise<void> {
  const result = await send<ScreenshotResponse>('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(outDir, `${name}.png`), Buffer.from(result.data, 'base64'))
}

function clickText(text: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const wanted = ${JSON.stringify(text)};
    const buttons = [...document.querySelectorAll('button')];
    const element =
      buttons.find(
        (entry) => (entry.innerText || '').trim() === wanted || (entry.getAttribute('aria-label') || '') === wanted
      ) ??
      buttons.find(
        (entry) => (entry.innerText || '').includes(wanted) || (entry.getAttribute('aria-label') || '').includes(wanted)
      );
    if (!element) return false;
    element.click();
    return true;
  })()`)
}

function clickRowButton(rowText: string, buttonText: string, index = 0): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const row = [...document.querySelectorAll('main ul > li')].find((entry) =>
      (entry.innerText || '').includes(${JSON.stringify(rowText)})
    );
    if (!row) return false;
    const buttons = [...row.querySelectorAll('button')];
    const element = ${JSON.stringify(buttonText)}
      ? buttons.find((entry) => (entry.innerText || '').trim() === ${JSON.stringify(buttonText)})
      : buttons[${index}];
    if (!element) return false;
    element.click();
    return true;
  })()`)
}

function setSearch(value: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const input = document.querySelector('input[type="search"]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
}

function setCategoryFilter(value: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const select = document.querySelector('main select');
    if (!select) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(select, ${JSON.stringify(value)});
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`)
}

function clickGroupHeader(category: string): Promise<boolean> {
  return evaluate<boolean>(`(() => {
    const button = [...document.querySelectorAll('main button[aria-expanded]')].find((entry) =>
      (entry.innerText || '').includes(${JSON.stringify(category)})
    );
    if (!button) return false;
    button.click();
    return true;
  })()`)
}

async function setMockMode(mode: string): Promise<string> {
  const response = await fetch(`http://127.0.0.1:11435/__mode?value=${mode}`)
  if (!response.ok) throw new Error(`mock mode failed: ${response.status}`)
  return ((await response.json()) as MockModeResponse).mode
}

interface BandRowSnapshot {
  label: string
  pressed: string | null
  text: string
}

interface InitialJournalSnapshot {
  header: string
  rail: string
  band: string
  bandRows: BandRowSnapshot[]
  listItems: number
  pressed: string[]
  svgCanvas: number
  bars: number
}

interface HeaderBandSnapshot {
  header: string
  band: string
}

interface PlainHeaderSnapshot {
  header: string
  rail: string
  band: string
}

interface GroupedSnapshot {
  expanded: { text: string; open: string | null }[]
  items: number
}

interface FilteredSnapshot {
  band: string
  pressed: string[]
  items: number
}

interface JournalDetailSnapshot {
  text: string
  activeMark: string
  markInView: boolean
  activeCards: number
  marks: number
  rail: string
}

interface RestoredSnapshot {
  category: boolean | undefined
  groups: { label: string | null; pressed: string[] }[]
  expanded: string | null
}

interface MissingSourceSnapshot {
  detail: boolean | undefined
  practice: boolean
  title: boolean | undefined
}

interface EmptyJournalSnapshot {
  header: string
  rail: string
  band: string
  slots: number
  drill: boolean
}

interface RowSnapshot {
  text: string
  expanded: string | null
  badge: boolean
  undo: boolean
}

interface JournalCounts {
  header: string
  rail: string
  band: string
  excludedSection: string
  excludedRows: number
  search: string
  category: string
  pressed: string[]
}

function rowSnapshot(text: string): Promise<RowSnapshot | null> {
  return evaluate<RowSnapshot | null>(`(() => {
    const row = [...document.querySelectorAll('main ul > li')].find((entry) =>
      (entry.innerText || '').includes(${JSON.stringify(text)})
    );
    if (!row) return null;
    return {
      text: row.innerText || '',
      expanded: row.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') ?? null,
      badge: (row.innerText || '').includes('已排除'),
      undo: [...row.querySelectorAll('button')].some(
        (button) => (button.innerText || '').trim() === '撤销排除'
      )
    };
  })()`)
}

interface RowActionControl {
  label: string
  height: number
  fontSize: string
  fontWeight: string
  paddingX: string
  paddingY: string
  radius: string
  borderColor: string
  background: string
  left: number
  right: number
  bottom: number
  group: number
}

interface RowActionReport {
  controls: RowActionControl[]
  gaps: number[]
  /** Largest bottom-edge spread inside one action group; 0 when one action. */
  baselineSpread: number
}

function rowActions(rowText?: string): Promise<RowActionReport | null> {
  return evaluate<RowActionReport | null>(`(() => {
    const rows = [...document.querySelectorAll('main ul > li')].filter((row) =>
      ${JSON.stringify(rowText ?? '')} ? (row.innerText || '').includes(${JSON.stringify(rowText ?? '')}) : true
    );
    const groups = new Map();
    const controls = [];
    for (const row of rows) {
      for (const button of row.querySelectorAll('button[data-row-action]')) {
        const rect = button.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const style = getComputedStyle(button);
        let group = groups.get(button.parentElement);
        if (!group) {
          group = { index: groups.size, rects: [] };
          groups.set(button.parentElement, group);
        }
        group.rects.push({ left: rect.left, right: rect.right, bottom: rect.bottom });
        controls.push({
          label: (button.innerText || button.getAttribute('aria-label') || '').trim(),
          height: rect.height,
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          paddingX: style.paddingLeft + ' ' + style.paddingRight,
          paddingY: style.paddingTop + ' ' + style.paddingBottom,
          radius: style.borderRadius,
          borderColor: style.borderTopColor,
          background: style.backgroundColor,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          group: group.index
        });
      }
    }
    const gaps = [];
    let baselineSpread = 0;
    for (const group of groups.values()) {
      const rects = group.rects.slice().sort((left, right) => left.left - right.left);
      for (let index = 1; index < rects.length; index += 1) {
        gaps.push(rects[index].left - rects[index - 1].right);
      }
      if (rects.length > 1) {
        const bottoms = rects.map((rect) => rect.bottom);
        baselineSpread = Math.max(baselineSpread, Math.max(...bottoms) - Math.min(...bottoms));
      }
    }
    return { controls, gaps, baselineSpread };
  })()`)
}

function checkRowActions(report: RowActionReport | null, label: string): void {
  if (report === null || report.controls.length < 2) {
    check(false, `${label}: multiple action controls render`, String(report?.controls.length))
    return
  }
  const heights = report.controls.map((control) => control.height)
  check(
    Math.max(...heights) - Math.min(...heights) <= 0.5,
    `${label}: actions share one control height`,
    JSON.stringify([...new Set(heights)])
  )
  const treatments = new Set(
    report.controls.map((control) =>
      [
        control.fontSize,
        control.fontWeight,
        control.paddingX,
        control.paddingY,
        control.radius,
        control.borderColor,
        control.background
      ].join('|')
    )
  )
  check(
    treatments.size === 1,
    `${label}: actions share one control treatment`,
    JSON.stringify([...treatments])
  )
  check(
    report.gaps.length > 0 && report.gaps.every((gap) => Math.abs(gap - 8) <= 0.5),
    `${label}: actions keep one spacing`,
    JSON.stringify(report.gaps)
  )
  check(
    report.baselineSpread <= 0.5,
    `${label}: actions share one baseline`,
    String(report.baselineSpread)
  )
}

function journalCounts(): Promise<JournalCounts> {
  return evaluate<JournalCounts>(`(() => ({
    header: document.querySelector('main header p')?.innerText ?? '',
    rail: document.querySelector('aside nav button[data-surface="journal"]')?.getAttribute('aria-label') ?? '',
    band: document.querySelector('section[aria-label="错题统计"]')?.innerText ?? '',
    excludedSection: document.querySelector('#journal-excluded-heading')?.parentElement?.innerText ?? '',
    excludedRows: [...document.querySelectorAll('#journal-excluded-heading ~ ul > li')].length,
    search: document.querySelector('input[type="search"]')?.value ?? '',
    category: document.querySelector('main select')?.value ?? '',
    pressed: [...document.querySelectorAll('main [role="group"] button[aria-pressed="true"]')].map(
      (button) => (button.innerText || '').trim()
    )
  }))()`)
}

await send('Runtime.enable')
await send('Page.enable')

// 1. Boot into the seeded profile and open 错题本.
await waitFor(`Boolean(document.querySelector('aside nav'))`, 'app shell boots')
await evaluate(`document.querySelector('aside nav button[data-surface="journal"]').click()`)
await waitFor(
  `document.querySelector('main header')?.innerText.includes('错题本')`,
  'journal page opens'
)

const initial = await evaluate<InitialJournalSnapshot>(`(() => {
  const band = document.querySelector('section[aria-label="错题统计"]');
  return {
    header: document.querySelector('main header p')?.innerText ?? '',
    rail: document.querySelector('aside nav button[data-surface="journal"]')?.getAttribute('aria-label') ?? '',
    band: band?.innerText ?? '',
    bandRows: [...(band?.querySelectorAll('button[aria-pressed]') ?? [])].map((button) => ({
      label: button.getAttribute('aria-label') ?? '',
      pressed: button.getAttribute('aria-pressed'),
      text: (button.innerText || '').trim()
    })),
    listItems: document.querySelectorAll('main ul > li').length,
    pressed: [...document.querySelectorAll('main [role="group"] button[aria-pressed="true"]')].map(
      (button) => (button.innerText || '').trim()
    ),
    svgCanvas: band?.querySelectorAll('svg, canvas').length ?? -1,
    bars: band?.querySelectorAll('button[aria-pressed] span[aria-hidden="true"] span').length ?? -1
  };
})()`)

check(
  initial.header === '14 条记录 · 1 条已排除',
  'header uses the all-time excluded form',
  initial.header
)
check(
  initial.rail === '错题本，14 条',
  'rail badge matches the all-time non-excluded count',
  initial.rail
)
check(
  initial.header.match(/^\d+/)?.[0] === initial.rail.match(/\d+/)?.[0],
  'rail badge and header count are the same number'
)
check(
  initial.band.includes('近 8 周 · 4 次批改'),
  'band states its range and review count',
  initial.band.split('\n')[1]
)
check(initial.band.includes('已排除 1 条'), 'band states the excluded count')
check(initial.band.includes('未完整'), 'current bucket is marked 未完整')
check(
  initial.band.includes('类别由批改生成，叫法可能不同；统计按原文分组，不做合并。'),
  'band carries the settled no-merge note'
)
check(initial.pressed.includes('近 8 周'), 'page opens at 近 8 周')
check(initial.pressed.includes('按时间'), 'grouping defaults to 按时间')
check(
  initial.listItems === 13,
  '8-week list includes excluded and deleted-source rows',
  String(initial.listItems)
)
check(
  initial.bandRows.length === 6,
  'band shows the top six categories',
  String(initial.bandRows.length)
)
check(initial.bandRows[0]?.text.includes('时态'), 'top category is 时态', initial.bandRows[0]?.text)
check(
  (initial.bandRows[0]?.label.match(/条/gu) ?? []).length >= 9,
  'band row accessible name carries every bucket count',
  initial.bandRows[0]?.label
)
check(initial.bandRows[0]?.pressed === 'false', 'no category is pressed initially')
check(initial.svgCanvas === 0, 'band uses no SVG or canvas')
check(initial.bars === 6 * 8, 'each visible row has one 6px bar per week', String(initial.bars))
check(
  initial.band.includes('另有 4 类 · 4 条'),
  'band summarizes the categories below the top six',
  initial.band.split('\n').find((line) => line.startsWith('另有'))
)
checkRowActions(await rowActions(), 'collapsed rows')
await screenshot('journal-default')
await send('Emulation.setDeviceMetricsOverride', {
  width: 1024,
  height: 820,
  deviceScaleFactor: 1,
  mobile: false
})
await sleep(200)
await screenshot('journal-1024')
const twoColumns = await evaluate<number>(`(() => {
  const band = document.querySelector('section[aria-label="错题统计"], section[aria-label="Mistake statistics"]');
  const grid = [...(band?.querySelectorAll('div') ?? [])].find(
    (entry) =>
      getComputedStyle(entry).display === 'grid' &&
      [...entry.children].filter((child) => child.tagName === 'BUTTON').length >= 4
  );
  return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : -1;
})()`)
await send('Emulation.setDeviceMetricsOverride', {
  width: 680,
  height: 820,
  deviceScaleFactor: 1,
  mobile: false
})
await sleep(200)
const oneColumn = await evaluate<number>(`(() => {
  const band = document.querySelector('section[aria-label="错题统计"], section[aria-label="Mistake statistics"]');
  const grid = [...(band?.querySelectorAll('div') ?? [])].find(
    (entry) =>
      getComputedStyle(entry).display === 'grid' &&
      [...entry.children].filter((child) => child.tagName === 'BUTTON').length >= 4
  );
  return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : -1;
})()`)
await screenshot('journal-680')
await send('Emulation.clearDeviceMetricsOverride')
await sleep(200)
check(twoColumns === 2, 'band keeps two columns at 1024', String(twoColumns))
check(oneColumn === 1, 'band stacks below 700', String(oneColumn))

// 2. One range control drives band + list, header stays all-time.
await clickText('近 6 个月')
await waitFor(
  `document.querySelector('section[aria-label="错题统计"]')?.innerText.includes('近 6 个月')`,
  '6-month stats'
)
await waitFor(`document.querySelectorAll('main ul > li').length === 14`, '6-month list')
const sixMonths = await evaluate<HeaderBandSnapshot>(`({
  header: document.querySelector('main header p')?.innerText ?? '',
  band: document.querySelector('section[aria-label="错题统计"]')?.innerText ?? ''
})`)
check(
  sixMonths.band.includes('近 6 个月 · 5 次批改'),
  '6-month band review count',
  sixMonths.band.split('\n')[1]
)
check(
  sixMonths.header === '14 条记录 · 1 条已排除',
  'header stays all-time across ranges',
  sixMonths.header
)
check(
  (await evaluate<number>(
    `document.querySelectorAll('section[aria-label="错题统计"] button[aria-pressed] span[aria-hidden="true"] span').length`
  )) === 36,
  '6-month band has one bar per month for six visible rows'
)

await clickText('全部')
await waitFor(`document.querySelectorAll('main ul > li').length === 15`, 'all-range list')
const allRange = await evaluate<string>(
  `document.querySelector('section[aria-label="错题统计"]')?.innerText ?? ''`
)
check(allRange.includes('全部 · 6 次批改'), 'all-range band review count')
await clickText('近 8 周')
await waitFor(`document.querySelectorAll('main ul > li').length === 13`, 'back to 8 weeks')

// 3. Category grouping: top group open, collapsible, filter opens its group.
await clickText('按类别')
await waitFor(
  `Boolean([...document.querySelectorAll('main button[aria-expanded]')].find((button) => (button.innerText || '').includes('时态')))`,
  'category groups render'
)
const grouped = await evaluate<GroupedSnapshot>(`(() => {
  const buttons = [...document.querySelectorAll('main button[aria-expanded]')];
  return {
    expanded: buttons.map((button) => ({
      text: (button.innerText || '').trim(),
      open: button.getAttribute('aria-expanded')
    })),
    items: document.querySelectorAll('main ul > li').length
  };
})()`)
check(
  grouped.expanded[0]?.open === 'true',
  'top category group opens on entry',
  JSON.stringify(grouped.expanded[0])
)
check(grouped.items === 4, 'only the open top group plus 已排除 render rows', String(grouped.items))
await clickGroupHeader('时态')
await waitFor(
  `[...document.querySelectorAll('main button[aria-expanded]')].find((button) => (button.innerText || '').includes('时态'))?.getAttribute('aria-expanded') === 'false'`,
  'top category group collapses'
)
await clickGroupHeader('时态')
await waitFor(
  `[...document.querySelectorAll('main button[aria-expanded]')].find((button) => (button.innerText || '').includes('时态'))?.getAttribute('aria-expanded') === 'true'`,
  'top category group reopens'
)

// 4. A band row filters the list only.
await evaluate(
  `document.querySelector('section[aria-label="错题统计"] button[aria-pressed]').click()`
)
await waitFor(
  `document.querySelector('main')?.innerText.includes('类别：时态')`,
  'band row sets the category filter'
)
await waitFor(
  `document.querySelectorAll('main ul > li').length === 3`,
  'category filter list settles'
)
const filtered = await evaluate<FilteredSnapshot>(`({
  band: document.querySelector('section[aria-label="错题统计"]')?.innerText ?? '',
  pressed: [...document.querySelectorAll('section[aria-label="错题统计"] button[aria-pressed="true"]')].map((button) => (button.innerText || '').trim()),
  items: document.querySelectorAll('main ul > li').length
})`)
check(
  filtered.band.includes('近 8 周 · 4 次批改'),
  'band stats do not change with the category filter'
)
check(filtered.pressed.length === 1, 'selected band row is highlighted')
check(filtered.items === 3, 'category filter narrows the list', String(filtered.items))
await evaluate(
  `document.querySelector('section[aria-label="错题统计"] button[aria-pressed="true"]').click()`
)
await waitFor(
  `!document.querySelector('main')?.innerText.includes('类别：时态')`,
  'clicking the selected band row clears the filter'
)

// 5. Free text and the empty result.
await setSearch('Lost Draft')
await waitFor(
  `document.querySelector('main')?.innerText.includes('近 8 周 · 1 条')`,
  'free-text filter'
)
await waitFor(
  `document.querySelectorAll('main ul > li').length === 1`,
  'free-text match becomes visible'
)
check(
  (await evaluate<number>(`document.querySelectorAll('main ul > li').length`)) === 1,
  'free text searches the document title'
)
await clickText('清除筛选')
await waitFor(
  `document.querySelector('input[type="search"]')?.value === '' && !document.querySelector('main')?.innerText.includes('搜索：Lost Draft')`,
  'clear search'
)
await setSearch('zzzz')
await waitFor(
  `document.querySelector('main')?.innerText.includes('没有符合条件的错题')`,
  'empty result copy'
)
check(
  await evaluate<boolean>(
    `[...document.querySelectorAll('main button')].some((button) => (button.innerText || '').trim() === '清除筛选')`
  ),
  'empty result offers 清除筛选'
)
await screenshot('journal-empty-result')
await clickText('清除筛选')
await waitFor(
  `!document.querySelector('main')?.innerText.includes('没有符合条件的错题')`,
  'clear the empty result'
)

// 6. Open the exact snapshot, then return with filters/grouping/row intact.
await clickText('按时间')
await waitFor(
  `[...document.querySelectorAll('main [role="group"] button[aria-pressed="true"]')].some((button) => (button.innerText || '').trim() === '按时间')`,
  'back to time grouping'
)
await clickRowButton('buyed', '', 0)
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('buyed'))?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') === 'true'`,
  'row expands'
)
checkRowActions(await rowActions('buyed'), 'expanded row')
await clickRowButton('buyed', '打开原文')
await waitFor(
  `Boolean([...document.querySelectorAll('main button')].find((button) => (button.innerText || '').includes('返回错题本')))`,
  'journal detail opens'
)
const detail = await evaluate<JournalDetailSnapshot>(`(() => {
  const activeMark = document.querySelector('button.review-mark[data-issue-id][data-active="true"]');
  const activeCard = [...document.querySelectorAll('main button[data-issue-id][data-active="true"]')];
  return {
    text: document.querySelector('main')?.innerText ?? '',
    activeMark: activeMark?.getAttribute('data-issue-id') ?? '',
    markInView: activeMark
      ? activeMark.getBoundingClientRect().top >= 0 &&
        activeMark.getBoundingClientRect().bottom <= window.innerHeight
      : false,
    activeCards: activeCard.length,
    marks: document.querySelectorAll('button.review-mark[data-issue-id]').length,
    rail: document.querySelector('aside nav button[aria-current="page"]')?.getAttribute('aria-label') ?? ''
  };
})()`)
check(detail.text.includes('原文快照'), 'detail shows the review snapshot')
check(detail.activeMark === 'i2-buyed', 'the linked issue is the active mark', detail.activeMark)
check(detail.markInView, 'the active mark is scrolled into view')
check(detail.activeCards >= 1, 'matching card is selected')
check(detail.marks >= 2, 'other marks stay visible')
check(detail.rail.includes('错题本'), 'rail stays on 错题本', detail.rail)
await screenshot('journal-detail')
await clickText('返回错题本')
await waitFor(
  `document.querySelector('main header')?.innerText.includes('错题本')`,
  'back to ledger'
)
const restored = await evaluate<RestoredSnapshot>(`(() => {
  const groups = [...document.querySelectorAll('main [role="group"]')].map((group) => ({
    label: group.getAttribute('aria-label'),
    pressed: [...group.querySelectorAll('button[aria-pressed="true"]')].map((button) => (button.innerText || '').trim())
  }));
  return {
    category: document.querySelector('main')?.innerText.includes('类别：时态'),
    groups,
    expanded: [...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('buyed'))?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') ?? null
  };
})()`)
check(restored.category === false, 'return restores the cleared filter')
check(
  restored.groups.find((group) => group.label === '时间范围')?.pressed.includes('近 8 周'),
  'return restores the range',
  JSON.stringify(restored.groups)
)
check(
  restored.groups.find((group) => group.label === '分组方式')?.pressed.includes('按时间'),
  'return restores the grouping',
  JSON.stringify(restored.groups)
)
check(restored.expanded === 'true', 'return restores the expanded row')

// 7. Scroll restoration with the full range.
await clickText('全部')
await waitFor(
  `document.querySelector('section[aria-label="错题统计"]')?.innerText.includes('全部 · 6 次批改')`,
  'all range for scroll test'
)
await waitFor(`document.querySelectorAll('main ul > li').length === 15`, 'all rows render')
await evaluate(`(() => {
  const scroller = [...document.querySelectorAll('main div')].find((entry) => entry.scrollHeight > entry.clientHeight + 200);
  if (scroller) scroller.scrollTop = 320;
  return scroller?.scrollTop ?? -1;
})()`)
await sleep(150)
const beforeScroll = await evaluate<number>(`(() => {
  const scroller = [...document.querySelectorAll('main div')].find((entry) => entry.scrollHeight > entry.clientHeight + 200);
  return scroller?.scrollTop ?? 0;
})()`)
await clickRowButton('buyed', '打开原文')
await waitFor(
  `document.querySelector('main')?.innerText.includes('原文快照')`,
  'detail from scrolled ledger'
)
await clickText('返回错题本')
await waitFor(
  `document.querySelector('main header')?.innerText.includes('错题本')`,
  'ledger after scroll test'
)
// The restore lands on the next animation frame; a backgrounded window may
// throttle that frame, so wait for the value instead of a fixed sleep.
const scrollRestored = await waitFor(
  `(() => {
    const scroller = [...document.querySelectorAll('main div')].find((entry) => entry.scrollHeight > entry.clientHeight + 200);
    return scroller ? Math.abs(scroller.scrollTop - ${beforeScroll}) <= 2 : false;
  })()`,
  'return restores the scroll position',
  3000
)
const afterScroll = await evaluate<number>(`(() => {
  const scroller = [...document.querySelectorAll('main div')].find((entry) => entry.scrollHeight > entry.clientHeight + 200);
  return scroller?.scrollTop ?? 0;
})()`)
check(beforeScroll > 0, 'ledger was scrolled before opening the source', String(beforeScroll))
check(
  scrollRestored && Math.abs(afterScroll - beforeScroll) <= 2,
  'return restores the scroll position',
  `${beforeScroll} -> ${afterScroll}`
)

// 8. Missing version: row snapshot stays, no fuzzy match.
await clickRowButton('Lost Draft', '打开原文')
await waitFor(
  `document.querySelector('main')?.innerText.includes('原文已不可用 · 记录仍保留')`,
  'missing source fallback'
)
const missing = await evaluate<MissingSourceSnapshot>(`({
  detail: document.querySelector('main')?.innerText.includes('返回错题本'),
  practice: [...document.querySelectorAll('main ul > li')]
    .find((row) => (row.innerText || '').includes('Lost Draft'))
    ?.innerText.includes('练这一类') ?? false,
  title: document.querySelector('main')?.innerText.includes('Lost Draft')
})`)
check(missing.detail === false, 'missing source does not open a detail')
check(missing.title, 'missing source keeps the snapshotted document title')
check(missing.practice, 'missing source keeps 练这一类 usable')

// 9. Empty profile: 0 counts, a quiet band, six dashed slots, no drill action.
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
  `document.querySelector('main header')?.innerText.includes('0 mistakes')`,
  'empty profile journal'
)
const empty = await evaluate<EmptyJournalSnapshot>(`(() => {
  const band = document.querySelector('section[aria-label="Mistake statistics"]');
  return {
    header: document.querySelector('main header p')?.innerText ?? '',
    rail: document.querySelector('aside nav button[data-surface="journal"]')?.getAttribute('aria-label') ?? '',
    band: band?.innerText ?? '',
    slots: band?.querySelectorAll('[data-level-slot]').length ?? -1,
    drill: [...document.querySelectorAll('main button')].some((button) =>
      /start drills/iu.test(button.innerText || '')
    )
  };
})()`)
check(empty.header === '0 mistakes · 0 reviews', 'empty header reads 0 counts', empty.header)
check(empty.rail === 'Mistakes, 0', 'empty rail badge shows 0', empty.rail)
check(!empty.drill, 'empty profile hides the drill action')
check(empty.band.includes('No mistakes to chart yet'), 'empty band is quiet')
check(empty.slots === 6, 'empty band reserves six dashed evidence slots', String(empty.slots))
await screenshot('journal-empty-profile')

// 10. A profile with no exclusions uses the first header form.
await evaluate(`document.querySelector('aside button[aria-haspopup="dialog"]').click()`)
await waitFor(`Boolean(document.querySelector('aside [role="dialog"]'))`, 'profile popover for p3')
await evaluate(`(() => {
  const button = [...document.querySelectorAll('aside [role="dialog"] button')].find((entry) =>
    (entry.innerText || '').includes('小周')
  );
  button?.click();
  return Boolean(button);
})()`)
await waitFor(
  `document.querySelector('main header')?.innerText.includes('1 条错题 · 1 次批改')`,
  'first header form'
)
const plainHeader = await evaluate<PlainHeaderSnapshot>(`({
  header: document.querySelector('main header p')?.innerText ?? '',
  rail: document.querySelector('aside nav button[data-surface="journal"]')?.getAttribute('aria-label') ?? '',
  band: document.querySelector('section[aria-label="错题统计"]')?.innerText ?? ''
})`)
check(
  plainHeader.header === '1 条错题 · 1 次批改',
  'header uses the no-exclusion form',
  plainHeader.header
)
check(
  plainHeader.rail === '错题本，1 条',
  'rail badge matches the no-exclusion header',
  plainHeader.rail
)
check(!plainHeader.band.includes('已排除'), 'band hides the excluded count when there are none')

// 11. Journal handoffs carry one drill scope through App/shell.
await evaluate(`document.querySelector('aside button[aria-haspopup="dialog"]').click()`)
await waitFor(
  `Boolean(document.querySelector('aside [role="dialog"]'))`,
  'profile popover back to p1'
)
await evaluate(`(() => {
  const button = [...document.querySelectorAll('aside [role="dialog"] button')].find((entry) =>
    (entry.innerText || '').includes('林')
  );
  button?.click();
  return Boolean(button);
})()`)
await waitFor(
  `document.querySelector('main header')?.innerText.includes('条记录')`,
  'back to the seeded profile'
)
await clickText('开始专项练习')
await waitFor(
  `[...document.querySelectorAll('main button')].some(
    (button) => (button.innerText || '').trim() === '常错优先' && button.getAttribute('aria-pressed') === 'true'
  )`,
  'header handoff is 常错优先'
)
check(
  (
    await evaluate<string>(
      `document.querySelector('aside nav button[aria-current="page"]')?.getAttribute('aria-label') ?? ''`
    )
  ).includes('专项练习'),
  'header handoff opens drills'
)
check(
  (await evaluate<string>(`document.querySelector('main')?.innerText ?? ''`)).includes(
    '练习记录存在本机；不会改文档，也不会写错题本'
  ),
  'drill range keeps the local-save line'
)
await evaluate(`document.querySelector('aside nav button[data-surface="journal"]').click()`)
await waitFor(
  `Boolean(document.querySelector('main input[type="search"]'))`,
  'journal back from drills'
)
await clickRowButton('buyed', '', 0)
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('buyed'))?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') === 'true'`,
  'row expands for 练这一类'
)
await clickRowButton('buyed', '练这一类')
await waitFor(
  `[...document.querySelectorAll('main button')].some(
    (button) => (button.innerText || '').trim() === '自己挑' && button.getAttribute('aria-pressed') === 'true'
  )`,
  'row handoff is 自己挑'
)
check(
  await evaluate<boolean>(
    `document.querySelector('main button[aria-haspopup="listbox"]')?.innerText.includes('时态') ?? false`
  ),
  'row handoff carries its category'
)
await evaluate(`document.querySelector('aside nav button[data-surface="journal"]').click()`)
await waitFor(`Boolean(document.querySelector('main input[type="search"]'))`, 'journal final')

// 12. False positives: second opinion, exclusions, undo, cancel/retry, replay state.
await setMockMode('agreed')
await clickRowButton('buyed', '', 0)
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('buyed'))?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') === 'true'`,
  'false-positive row expands'
)
await clickRowButton('buyed', '标记为误判')
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('buyed'))?.innerText.includes('模型认同：不是错误')`,
  'second opinion agrees'
)
check(
  (await rowSnapshot('buyed'))?.text.includes('模型认同：不是错误'),
  'agreed renders the settled zh copy'
)
checkRowActions(await rowActions('buyed'), 'second-opinion row')
await screenshot('journal-second-opinion-agreed')
await clickRowButton('buyed', '保留这条')
await waitFor(
  `![...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('buyed'))?.innerText.includes('模型认同')`,
  'keep writes nothing and closes the prompt'
)
let counts = await journalCounts()
check(counts.header === '14 条记录 · 1 条已排除', 'keep leaves the counts untouched', counts.header)

await setMockMode('disagreed')
await clickRowButton('buyed', '标记为误判')
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('buyed'))?.innerText.includes('这里用过去式也对。')`,
  'second opinion disagrees with an L1 reason'
)
const disagreed = await rowSnapshot('buyed')
check(disagreed?.text.includes('模型坚持：有错'), 'disagreed renders the settled zh copy')
check(
  disagreed?.text.includes('这里用过去式也对。'),
  'disagreed carries the model reason',
  disagreed?.text
)
await clickRowButton('buyed', '仍然排除')
await waitFor(
  `document.querySelector('main header p')?.innerText === '13 条记录 · 2 条已排除' &&
   [...document.querySelectorAll('#journal-excluded-heading ~ ul > li')].some((row) => (row.innerText || '').includes('buyed')) &&
   document.querySelector('section[aria-label="错题统计"]')?.innerText.includes('已排除 2 条')`,
  'exclusion refreshes the list, header, and band'
)
counts = await journalCounts()
check(counts.rail === '错题本，13 条', 'exclusion updates the rail badge', counts.rail)
check(counts.band.includes('已排除 2 条'), 'exclusion updates the band count')
check(
  counts.excludedRows === 2,
  'excluded section holds both excluded rows',
  String(counts.excludedRows)
)
const bandShiTai = await evaluate<string>(`(() => {
  const button = [...document.querySelectorAll('section[aria-label="错题统计"] button[aria-pressed]')]
    .find((entry) => (entry.getAttribute('aria-label') || '').startsWith('时态'));
  return button?.getAttribute('aria-label') ?? '';
})()`)
check(bandShiTai.includes('共 2 条'), 'excluded events leave the category stats', bandShiTai)
const excludedBuyed = await rowSnapshot('buyed')
check(excludedBuyed?.badge === true, 'row moves to 已排除 with its badge')
check(excludedBuyed?.text.includes('模型坚持：有错'), 'excluded row records the second opinion')
check(excludedBuyed?.text.includes('这里用过去式也对。'), 'excluded row records the L1 reason')
check(excludedBuyed?.undo === true, '撤销排除 is visible on the excluded row')
check(excludedBuyed?.expanded === 'true', 'the expanded row survives the refresh')
checkRowActions(await rowActions('buyed'), 'excluded row')
await screenshot('journal-excluded-section')

await clickRowButton('buyed', '撤销排除')
await waitFor(
  `document.querySelector('main header p')?.innerText === '14 条记录 · 1 条已排除' &&
   ![...document.querySelectorAll('#journal-excluded-heading ~ ul > li')].some((row) => (row.innerText || '').includes('buyed')) &&
   document.querySelector('section[aria-label="错题统计"]')?.innerText.includes('已排除 1 条')`,
  'undo restores the list, counts, and band'
)
counts = await journalCounts()
check(counts.rail === '错题本，14 条', 'undo restores the rail badge', counts.rail)
check(counts.band.includes('已排除 1 条'), 'undo restores the band count')
check(counts.excludedRows === 1, 'undo removes the row from 已排除', String(counts.excludedRows))
check((await rowSnapshot('buyed'))?.badge === false, 'undone row returns to the ledger')

// Unavailable: no request answer, still mark, never blocks.
await setMockMode('error')
await clickRowButton('quick', '', 0)
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('quick'))?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') === 'true'`,
  'unavailable row expands'
)
await clickRowButton('quick', '标记为误判')
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('quick'))?.innerText.includes('这次没能复核')`,
  'failed call is the unavailable outcome'
)
check((await rowSnapshot('quick'))?.text.includes('照样标记'), 'unavailable offers 照样标记')
checkRowActions(await rowActions('quick'), 'unavailable second-opinion row')
await clickRowButton('quick', '照样标记')
await waitFor(
  `document.querySelector('main header p')?.innerText === '13 条记录 · 2 条已排除' &&
   [...document.querySelectorAll('#journal-excluded-heading ~ ul > li')].some((row) => (row.innerText || '').includes('quick')) &&
   document.querySelector('section[aria-label="错题统计"]')?.innerText.includes('已排除 2 条')`,
  'unavailable exclusion still appends'
)
const excludedQuick = await rowSnapshot('quick')
check(
  excludedQuick?.badge === true,
  'unavailable exclusion moves the row',
  JSON.stringify(excludedQuick)
)
check(excludedQuick?.text.includes('这次没能复核'), 'unavailable outcome is recorded')

// Cancel is a real stop; the next start is a manual retry on the same event.
await setMockMode('slow')
await clickRowButton('ask', '', 0)
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('ask'))?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') === 'true'`,
  'cancel row expands'
)
await clickRowButton('ask', '标记为误判')
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('ask'))?.innerText.includes('正在请模型复核…')`,
  'second opinion runs status-only'
)
await clickRowButton('ask', '取消')
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('ask'))?.innerText.includes('已取消')`,
  'cancel returns the row to its settled state'
)
check((await journalCounts()).header === '13 条记录 · 2 条已排除', 'cancel writes no event')
await setMockMode('agreed')
await clickRowButton('ask', '标记为误判')
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('ask'))?.innerText.includes('模型认同：不是错误')`,
  'retry starts a fresh run'
)
await clickRowButton('ask', '保留这条')
await waitFor(
  `![...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('ask'))?.innerText.includes('模型认同')`,
  'retry result can be kept'
)

// Search, grouping, expanded row, and scroll survive the exclusion refresh.
await setSearch('buyed')
await setCategoryFilter('时态')
await waitFor(
  `document.querySelector('input[type="search"]')?.value === 'buyed' &&
   document.querySelector('main select')?.value === '时态' &&
   [...document.querySelectorAll('main ul > li')].length === 1`,
  'category and search filter to the reopen target'
)
await clickRowButton('buyed', '', 0)
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('buyed'))?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') === 'true'`,
  'filtered row expands'
)
await setMockMode('disagreed')
await clickRowButton('buyed', '标记为误判')
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('buyed'))?.innerText.includes('模型坚持：有错')`,
  'filtered second opinion settles'
)
await clickRowButton('buyed', '仍然排除')
await waitFor(
  `document.querySelector('main header p')?.innerText === '12 条记录 · 3 条已排除' &&
   [...document.querySelectorAll('#journal-excluded-heading ~ ul > li')].some((row) => (row.innerText || '').includes('buyed')) &&
   document.querySelector('section[aria-label="错题统计"]')?.innerText.includes('已排除 3 条')`,
  'filtered exclusion updates counts'
)
counts = await journalCounts()
check(counts.search === 'buyed', 'search survives exclude/undo refresh', counts.search)
check(counts.category === '时态', 'category filter survives exclude refresh', counts.category)
check(
  counts.pressed.includes('近 8 周'),
  'range survives exclude refresh',
  JSON.stringify(counts.pressed)
)
check(
  counts.pressed.includes('按时间'),
  'grouping survives exclude refresh',
  JSON.stringify(counts.pressed)
)
check(
  (await rowSnapshot('buyed'))?.expanded === 'true',
  'expanded excluded row survives the refresh'
)
await clickText('清除筛选')
await waitFor(
  `document.querySelector('input[type="search"]')?.value === ''`,
  'clear before scroll test'
)
await clickText('全部')
await waitFor(
  `document.querySelector('section[aria-label="错题统计"]')?.innerText.includes('全部 · 6 次批改')`,
  'all range for exclusion scroll test'
)
await waitFor(
  `document.querySelectorAll('main ul > li').length === 15`,
  'all exclusion rows render'
)
await evaluate(`(() => {
  const scroller = [...document.querySelectorAll('main div')].find((entry) => entry.scrollHeight > entry.clientHeight + 200);
  if (scroller) scroller.scrollTop = 120;
  return scroller?.scrollTop ?? -1;
})()`)
await sleep(150)
const beforeExcludeScroll = await evaluate<number>(`(() => {
  const scroller = [...document.querySelectorAll('main div')].find((entry) => entry.scrollHeight > entry.clientHeight + 200);
  return scroller?.scrollTop ?? 0;
})()`)
await setMockMode('agreed')
await clickRowButton('question', '', 0)
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('question'))?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') === 'true'`,
  'scroll-test row expands'
)
await clickRowButton('question', '标记为误判')
await waitFor(
  `[...document.querySelectorAll('main ul > li')].find((row) => (row.innerText || '').includes('question'))?.innerText.includes('模型认同：不是错误')`,
  'scroll-test second opinion agrees'
)
await clickRowButton('question', '仍然排除')
await waitFor(
  `document.querySelector('main header p')?.innerText === '11 条记录 · 4 条已排除' &&
   [...document.querySelectorAll('#journal-excluded-heading ~ ul > li')].some((row) => (row.innerText || '').includes('question')) &&
   document.querySelector('section[aria-label="错题统计"]')?.innerText.includes('已排除 4 条')`,
  'fourth exclusion updates counts'
)
counts = await journalCounts()
check(counts.excludedRows === 4, 'excluded section holds four rows', String(counts.excludedRows))
check(counts.band.includes('已排除 4 条'), 'band tracks all four exclusions')
check(
  counts.band.includes('另有 3 类 · 3 条'),
  'excluded categories leave the band tail',
  counts.band
)
check(
  counts.pressed.includes('全部'),
  'range survives the scroll refresh',
  JSON.stringify(counts.pressed)
)
check(
  counts.pressed.includes('按时间'),
  'grouping survives the scroll refresh',
  JSON.stringify(counts.pressed)
)
const excludeScrollKept = await waitFor(
  `(() => {
    const scroller = [...document.querySelectorAll('main div')].find((entry) => entry.scrollHeight > entry.clientHeight + 200);
    return scroller ? Math.abs(scroller.scrollTop - ${beforeExcludeScroll}) <= 2 : false;
  })()`,
  'exclude refresh keeps the scroll position',
  3000
)
const afterExcludeScroll = await evaluate<number>(`(() => {
  const scroller = [...document.querySelectorAll('main div')].find((entry) => entry.scrollHeight > entry.clientHeight + 200);
  return scroller?.scrollTop ?? 0;
})()`)
check(beforeExcludeScroll > 0, 'ledger was scrolled before excluding', String(beforeExcludeScroll))
check(
  excludeScrollKept && Math.abs(afterExcludeScroll - beforeExcludeScroll) <= 2,
  'exclude refresh keeps the scroll position',
  `${beforeExcludeScroll} -> ${afterExcludeScroll}`
)
const agreedExcluded = await rowSnapshot('question')
check(agreedExcluded?.badge === true, 'agreed row is excluded')
check(agreedExcluded?.text.includes('模型认同：不是错误'), 'agreed outcome is recorded')
check(agreedExcluded?.undo === true, 'undo stays visible after the scroll refresh')
await screenshot('journal-final-exclusions')

console.log(`\nScreenshots: ${outDir}`)
if (failures.length > 0) {
  console.log(`\n${failures.length} failure(s): ${failures.join(' | ')}`)
  process.exitCode = 1
} else {
  console.log('\nAll smoke checks passed.')
}
ws.close()
