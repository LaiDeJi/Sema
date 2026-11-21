import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const endpoint = process.env.CDP ?? 'http://127.0.0.1:9333'
const outDir =
  process.env.SHOT_DIR ?? '/var/folders/xw/b_24d3sx7bv18t2cfd2sr5sr0000gn/T/opencode/t22-shots'
await mkdir(outDir, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const failures = []
function check(condition, label, detail = '') {
  if (condition) console.log(`PASS ${label}${detail ? ` — ${detail}` : ''}`)
  else {
    failures.push(label)
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function listTargets() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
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

async function waitFor(expression, label, timeout = 10_000) {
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

async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(outDir, `${name}.png`), Buffer.from(result.data, 'base64'))
}

function clickText(text) {
  return evaluate(`(() => {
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

function clickRowButton(rowText, buttonText, index = 0) {
  return evaluate(`(() => {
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

function setSearch(value) {
  return evaluate(`(() => {
    const input = document.querySelector('input[type="search"]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
}

function clickGroupHeader(category) {
  return evaluate(`(() => {
    const button = [...document.querySelectorAll('main button[aria-expanded]')].find((entry) =>
      (entry.innerText || '').includes(${JSON.stringify(category)})
    );
    if (!button) return false;
    button.click();
    return true;
  })()`)
}

await send('Runtime.enable')
await send('Page.enable')

// 1. Boot into the seeded profile and open 错题本.
await waitFor(`Boolean(document.querySelector('aside nav'))`, 'app shell boots')
await evaluate(`document.querySelectorAll('aside nav button')[1].click()`)
await waitFor(
  `document.querySelector('main header')?.innerText.includes('错题本')`,
  'journal page opens'
)

const initial = await evaluate(`(() => {
  const band = document.querySelector('section[aria-label="错题统计"]');
  return {
    header: document.querySelector('main header p')?.innerText ?? '',
    rail: document.querySelectorAll('aside nav button')[1]?.getAttribute('aria-label') ?? '',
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
await screenshot('journal-default')
await send('Emulation.setDeviceMetricsOverride', {
  width: 1024,
  height: 820,
  deviceScaleFactor: 1,
  mobile: false
})
await sleep(200)
await screenshot('journal-1024')
const twoColumns = await evaluate(`(() => {
  const band = document.querySelector('section[aria-label="错题统计"], section[aria-label="Mistake statistics"]');
  const grid = [...(band?.querySelectorAll('div') ?? [])].find(
    (entry) => getComputedStyle(entry).display === 'grid' && entry.children.length >= 4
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
const oneColumn = await evaluate(`(() => {
  const band = document.querySelector('section[aria-label="错题统计"], section[aria-label="Mistake statistics"]');
  const grid = [...(band?.querySelectorAll('div') ?? [])].find(
    (entry) => getComputedStyle(entry).display === 'grid' && entry.children.length >= 4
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
const sixMonths = await evaluate(`({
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
  (await evaluate(
    `document.querySelectorAll('section[aria-label="错题统计"] button[aria-pressed] span[aria-hidden="true"] span').length`
  )) === 36,
  '6-month band has one bar per month for six visible rows'
)

await clickText('全部')
await waitFor(`document.querySelectorAll('main ul > li').length === 15`, 'all-range list')
const allRange = await evaluate(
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
const grouped = await evaluate(`(() => {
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
check(grouped.items === 3, 'only the open top group renders rows', String(grouped.items))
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
const filtered = await evaluate(`({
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
  (await evaluate(`document.querySelectorAll('main ul > li').length`)) === 1,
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
  await evaluate(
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
await clickRowButton('buyed', '打开原文')
await waitFor(
  `Boolean([...document.querySelectorAll('main button')].find((button) => (button.innerText || '').includes('返回错题本')))`,
  'journal detail opens'
)
const detail = await evaluate(`(() => {
  const activeMark = document.querySelector('[data-issue-id][data-active="true"]');
  const activeCard = [...document.querySelectorAll('main button[aria-expanded="true"]')];
  return {
    text: document.querySelector('main')?.innerText ?? '',
    activeMark: activeMark?.innerText ?? '',
    markInView: activeMark
      ? activeMark.getBoundingClientRect().top >= 0 &&
        activeMark.getBoundingClientRect().bottom <= window.innerHeight
      : false,
    activeCards: activeCard.length,
    marks: document.querySelectorAll('[data-issue-id]').length,
    rail: document.querySelector('aside nav button[aria-current="page"]')?.getAttribute('aria-label') ?? ''
  };
})()`)
check(detail.text.includes('原文快照'), 'detail shows the review snapshot')
check(detail.activeMark === 'buyed', 'the linked issue is the active mark', detail.activeMark)
check(detail.markInView, 'the active mark is scrolled into view')
check(detail.activeCards >= 1, 'matching card is expanded')
check(detail.marks >= 2, 'other marks stay visible')
check(detail.rail.includes('错题本'), 'rail stays on 错题本', detail.rail)
await screenshot('journal-detail')
await clickText('返回错题本')
await waitFor(
  `document.querySelector('main header')?.innerText.includes('错题本')`,
  'back to ledger'
)
const restored = await evaluate(`(() => {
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
const beforeScroll = await evaluate(`(() => {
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
await sleep(200)
const afterScroll = await evaluate(`(() => {
  const scroller = [...document.querySelectorAll('main div')].find((entry) => entry.scrollHeight > entry.clientHeight + 200);
  return scroller?.scrollTop ?? 0;
})()`)
check(beforeScroll > 0, 'ledger was scrolled before opening the source', String(beforeScroll))
check(
  Math.abs(afterScroll - beforeScroll) <= 2,
  'return restores the scroll position',
  `${beforeScroll} -> ${afterScroll}`
)

// 8. Missing version: row snapshot stays, no fuzzy match.
await clickRowButton('Lost Draft', '打开原文')
await waitFor(
  `document.querySelector('main')?.innerText.includes('原文已不可用 · 记录仍保留')`,
  'missing source fallback'
)
const missing = await evaluate(`({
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
const empty = await evaluate(`(() => {
  const band = document.querySelector('section[aria-label="Mistake statistics"]');
  return {
    header: document.querySelector('main header p')?.innerText ?? '',
    rail: document.querySelectorAll('aside nav button')[1]?.getAttribute('aria-label') ?? '',
    band: band?.innerText ?? '',
    slots: band?.querySelector('div[aria-hidden="true"]')?.children.length ?? -1,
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
const plainHeader = await evaluate(`({
  header: document.querySelector('main header p')?.innerText ?? '',
  rail: document.querySelectorAll('aside nav button')[1]?.getAttribute('aria-label') ?? '',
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
    await evaluate(
      `document.querySelector('aside nav button[aria-current="page"]')?.getAttribute('aria-label') ?? ''`
    )
  ).includes('专项练习'),
  'header handoff opens drills'
)
check(
  (await evaluate(`document.querySelector('main')?.innerText ?? ''`)).includes(
    '练习记录存在本机；不会改文档，也不会写错题本'
  ),
  'drill range keeps the local-save line'
)
await evaluate(`document.querySelectorAll('aside nav button')[1].click()`)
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
  await evaluate(
    `document.querySelector('main button[aria-haspopup="listbox"]')?.innerText.includes('时态') ?? false`
  ),
  'row handoff carries its category'
)
await evaluate(`document.querySelectorAll('aside nav button')[1].click()`)
await waitFor(`Boolean(document.querySelector('main input[type="search"]'))`, 'journal final')
await screenshot('journal-final')

console.log(`\nScreenshots: ${outDir}`)
if (failures.length > 0) {
  console.log(`\n${failures.length} failure(s): ${failures.join(' | ')}`)
  process.exitCode = 1
} else {
  console.log('\nAll smoke checks passed.')
}
ws.close()
