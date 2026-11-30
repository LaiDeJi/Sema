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
      gate={{ minimum: 20, current: 100, remaining: 0, met: true }}
      onNewDocument={noop}
      running={false}
      reviewing={false}
      correctnessReportAvailable
      correctnessTextUnchanged={false}
      currentVersionId="v1"
      targetLanguage="en"
      onSelectVersion={noop}
      hasCorrectnessReport
      hasImprovementReport
      workspace="writing"
      onModeChange={noop}
      onStart={noop}
      onCancel={noop}
      onBackToWriting={noop}
      onViewFeedback={noop}
      onViewResult={noop}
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

    const viewing = renderTopBar({ workspace: 'correctness', reviewing: true })
    expect(modeButtonTag(viewing, 'writing')).toContain('aria-pressed="false"')
    expect(modeButtonTag(viewing, 'correctness')).toContain('aria-pressed="true"')

    // A selected mode with no saved result still owns the workspace.
    const empty = renderTopBar({
      workspace: 'improvement',
      reviewing: false,
      hasImprovementReport: false
    })
    expect(modeButtonTag(empty, 'writing')).toContain('aria-pressed="false"')
    expect(modeButtonTag(empty, 'improvement')).toContain('aria-pressed="true"')
  })
})

describe('primary action labels', () => {
  it('gives Writing both Check errors and Improve to goal level', () => {
    const html = renderTopBar({
      workspace: 'writing',
      hasCorrectnessReport: true,
      hasImprovementReport: true
    })
    expect(html).toContain('data-primary-action=""')
    expect(html).toContain('data-secondary-action=""')
    expect(html).toContain('检查错误')
    expect(html).toContain('生成目标水平示范')
    expect(html).not.toContain('重新检查')
    expect(html).not.toContain('重新生成示范')
  })

  it('uses 检查错误 for the first correctness pass', () => {
    const html = renderTopBar({
      workspace: 'correctness',
      hasCorrectnessReport: false,
      correctnessReportAvailable: false
    })
    expect(html).toContain('检查错误')
    expect(html).not.toContain('重新检查')
    expect(html).not.toContain('查看结果')
  })

  it('uses 重新检查 when the text changed after a correctness report', () => {
    const html = renderTopBar({
      workspace: 'correctness',
      hasCorrectnessReport: true,
      reviewing: false,
      correctnessTextUnchanged: false
    })
    expect(html).toContain('重新检查')
    expect(html).not.toContain('查看结果')
  })

  it('uses 查看结果 for unchanged live text and hides it while viewing the report', () => {
    const live = renderTopBar({
      workspace: 'correctness',
      hasCorrectnessReport: true,
      reviewing: false,
      correctnessTextUnchanged: true
    })
    expect(live).toContain('查看结果')
    expect(live).not.toContain('重新检查')

    const viewing = renderTopBar({
      workspace: 'correctness',
      hasCorrectnessReport: true,
      reviewing: true,
      correctnessTextUnchanged: true
    })
    expect(viewing).toContain('重新检查')
    expect(viewing).not.toContain('查看结果')
  })

  it('uses improvement-specific labels instead of review copy', () => {
    const first = renderTopBar({
      workspace: 'improvement',
      hasImprovementReport: false
    })
    expect(first).toContain('生成目标水平示范')
    expect(first).not.toContain('重新检查')

    const again = renderTopBar({ workspace: 'improvement', hasImprovementReport: true })
    expect(again).toContain('重新生成示范')
    expect(again).not.toContain('重新检查')
  })

  it('offers only Cancel while a run streams', () => {
    const html = renderTopBar({ running: true })
    expect(html).toContain('取消')
    expect(html).not.toContain('重新检查')
    expect(html).not.toContain('data-secondary-action')
  })
})

describe('visible View feedback action', () => {
  it('sits beside the version control while the live editor is open', () => {
    const html = renderTopBar({
      reviewing: false,
      correctnessReportAvailable: true,
      correctnessTextUnchanged: false
    })
    expect(html).toContain('查看反馈')
    const versionAt = html.indexOf('aria-label="版本 v1"')
    const viewAt = html.indexOf('查看反馈')
    const moreAt = html.indexOf('aria-label="更多操作"')
    expect(versionAt).toBeGreaterThan(-1)
    expect(viewAt).toBeGreaterThan(versionAt)
    expect(moreAt).toBeGreaterThan(viewAt)
  })

  it('hides while the report is already open, during a run, or without a correctness report', () => {
    expect(renderTopBar({ reviewing: true, workspace: 'correctness' })).not.toContain('查看反馈')
    expect(renderTopBar({ workspace: 'improvement' })).not.toContain('查看反馈')
    expect(renderTopBar({ running: true })).not.toContain('查看反馈')
    expect(renderTopBar({ correctnessReportAvailable: false })).not.toContain('查看反馈')
  })
})

describe('studio top bar controls', () => {
  it('gives the More actions trigger and the primary action the same control box', () => {
    const html = renderTopBar()
    const more = buttonTag(html, (tag) => tag.includes('aria-label="更多操作"'))
    const primary = buttonTag(html, (tag) => tag.includes('data-primary-action'))

    expect(more).not.toBeNull()
    expect(primary).not.toBeNull()
    for (const tag of [more, primary]) {
      expect(tag).toContain('text-control')
      expect(tag).toContain('font-medium')
      expect(tag).toContain('px-3.5')
      expect(tag).toContain('py-2')
      expect(tag).toContain('rounded-token')
      expect(tag).toContain('border')
    }
    expect(more).toContain('border-line-strong')
    expect(primary).toContain('bg-accent')
  })

  it('keeps the More actions label hidden below the existing breakpoint', () => {
    const html = renderTopBar()
    expect(html).toContain('<span class="max-[900px]:hidden">更多操作</span>')
  })
})
