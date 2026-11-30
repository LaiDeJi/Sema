import type { Document, DocumentVersion } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import {
  MoreActionsMenuItems,
  TopBar,
  type MoreActionsMenuItemsProps,
  type TopBarProps
} from './top-bar'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const version: DocumentVersion = {
  id: 'v1',
  documentId: 'd1',
  reviewedAt: '2026-11-21T08:00:00.000Z',
  text: 'A late latte, please.',
  issues: [],
  summaryL1: '整体清楚。',
  estimatedLevel: { framework: 'cefr', level: 'B1' },
  wordCount: 4,
  model: 'deepseek-chat',
  elapsedMs: 1200
}

const document: Document = {
  schemaVersion: 1,
  id: 'd1',
  meta: {
    title: 'A Late Latte',
    kind: 'free',
    targetWords: 20,
    unit: 'word',
    createdAt: '2026-11-21T07:00:00.000Z',
    updatedAt: '2026-11-21T08:00:00.000Z'
  },
  working: { type: 'doc', content: [{ type: 'paragraph' }] },
  versions: [version]
}

const noop = (): void => undefined

function renderMenu(overrides: Partial<MoreActionsMenuItemsProps> = {}): string {
  return renderToStaticMarkup(
    <MoreActionsMenuItems
      document={document}
      running={false}
      currentVersionId="v1"
      targetLanguage="en"
      unit="word"
      onSelectVersion={noop}
      onNewDocument={noop}
      onClose={noop}
      {...overrides}
    />
  )
}

function renderTopBar(overrides: Partial<TopBarProps> = {}): string {
  return renderToStaticMarkup(
    <TopBar
      document={document}
      onNewDocument={noop}
      running={false}
      currentVersionId="v1"
      targetLanguage="en"
      onSelectVersion={noop}
      workspace="writing"
      onModeChange={noop}
      onBackToWriting={noop}
      {...overrides}
    />
  )
}

/** Split SSR output into one block per menu row, icon included. */
function menuItemBlocks(html: string): string[] {
  return html
    .split(/(?=<[^>]*role="menuitem")/)
    .filter((block) => block.includes('role="menuitem"'))
}

function modeButtonTag(html: string, mode: string): string {
  return html.match(new RegExp(`<button[^>]*data-mode="${mode}"[^>]*>`))?.[0] ?? ''
}

function buttonTag(html: string, match: (tag: string, body: string) => boolean): string | null {
  for (const entry of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    if (match(entry[1] ?? '', entry[2] ?? '')) return entry[1] ?? ''
  }
  return null
}

describe('More actions menu', () => {
  it('draws one decorative line icon on every visible top-level row', () => {
    for (const html of [renderMenu({ running: true, currentVersionId: null }), renderMenu()]) {
      const rows = menuItemBlocks(html)
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) {
        expect(row).toContain('<svg')
        expect(row).toMatch(/<svg[^>]*aria-hidden="true"/)
        expect(row).toContain('stroke="currentColor"')
      }
    }
  })

  it('keeps only the version selector, read-only notice, and New document', () => {
    const html = renderMenu()
    expect(html).toContain('aria-label="版本 v1"')
    expect(html).toContain('新文档')
    expect(html).not.toContain('回到写作')
    expect(html).not.toContain('查看反馈')
    expect(html).not.toContain('检查错误')
  })

  it('shows the read-only notice while a run streams', () => {
    const runningHtml = renderMenu({
      running: true,
      currentVersionId: null
    })
    expect(runningHtml).toContain('批改中 · 正文只读')
    expect(runningHtml).toContain('disabled=""')
  })

  it('no longer prefixes New document with a plus glyph', () => {
    const html = renderMenu()
    expect(html).not.toContain('＋')
  })
})

describe('studio workspace switch', () => {
  it('offers 写作, 检查错误, and 目标水平示范 as one switch', () => {
    const html = renderTopBar()
    expect(html).toContain('data-mode="writing"')
    expect(html).toContain('data-mode="correctness"')
    expect(html).toContain('data-mode="improvement"')
    expect(html).toContain('写作')
    expect(html).toContain('检查错误')
    expect(html).toContain('目标水平示范')
  })

  it('marks the selected workspace active without inferring it from a report', () => {
    const writing = renderTopBar({ workspace: 'writing' })
    expect(modeButtonTag(writing, 'writing')).toContain('aria-pressed="true"')

    const viewing = renderTopBar({ workspace: 'correctness' })
    expect(modeButtonTag(viewing, 'writing')).toContain('aria-pressed="false"')
    expect(modeButtonTag(viewing, 'correctness')).toContain('aria-pressed="true"')

    const empty = renderTopBar({ workspace: 'improvement' })
    expect(modeButtonTag(empty, 'writing')).toContain('aria-pressed="false"')
    expect(modeButtonTag(empty, 'improvement')).toContain('aria-pressed="true"')
  })

  it('locks every workspace tab while a run streams', () => {
    const html = renderTopBar({ running: true })
    for (const mode of ['writing', 'correctness', 'improvement']) {
      expect(modeButtonTag(html, mode)).toContain('disabled=""')
    }
  })
})

describe('reduced document bar', () => {
  it('keeps identity, the version control, the workspace switch, and More actions', () => {
    const html = renderTopBar()
    expect(html).toContain('A Late Latte')
    expect(html).toContain('自由写作')
    expect(html).toContain('aria-label="版本 v1"')
    expect(html).toContain('data-mode="writing"')
    expect(html).toContain('aria-label="更多操作"')
  })

  it('carries no workspace action of its own', () => {
    for (const workspace of ['writing', 'correctness', 'improvement'] as const) {
      const html = renderTopBar({ workspace })
      expect(html).not.toContain('data-primary-action')
      expect(html).not.toContain('data-secondary-action')
      expect(html).not.toContain('查看反馈')
      expect(html).not.toContain('查看结果')
      expect(html).not.toContain('重新检查')
      expect(html).not.toContain('重新生成示范')
      expect(html).not.toContain('生成目标水平示范')
      expect(html).not.toContain('取消')
    }
  })

  it('gives the More actions trigger the shared control box', () => {
    const html = renderTopBar()
    const more = buttonTag(html, (tag) => tag.includes('aria-label="更多操作"'))

    expect(more).not.toBeNull()
    expect(more).toContain('text-control')
    expect(more).toContain('font-medium')
    expect(more).toContain('px-3.5')
    expect(more).toContain('py-2')
    expect(more).toContain('rounded-token')
    expect(more).toContain('border')
    expect(more).toContain('border-line-strong')
  })

  it('keeps the More actions label hidden below the existing breakpoint', () => {
    const html = renderTopBar()
    expect(html).toContain('<span class="max-[900px]:hidden">更多操作</span>')
  })
})
