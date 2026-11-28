import type { Document, DocumentVersion } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { MoreActionsMenuItems, TopBar, type MoreActionsMenuItemsProps } from './top-bar'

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
      reviewing
      reportAvailable
      currentVersionId="v1"
      targetLanguage="en"
      unit="word"
      onSelectVersion={noop}
      onBackToWriting={noop}
      onViewFeedback={noop}
      onNewDocument={noop}
      onClose={noop}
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

function buttonTag(html: string, match: (tag: string, body: string) => boolean): string | null {
  for (const entry of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    if (match(entry[1] ?? '', entry[2] ?? '')) return entry[1] ?? ''
  }
  return null
}

describe('More actions menu', () => {
  it('draws one decorative line icon on every visible top-level row', () => {
    for (const html of [
      renderMenu({ running: true, reportAvailable: false, currentVersionId: null }),
      renderMenu({ reviewing: true }),
      renderMenu({ reviewing: false })
    ]) {
      const rows = menuItemBlocks(html)
      expect(rows.length).toBeGreaterThan(1)
      for (const row of rows) {
        expect(row).toContain('<svg')
        expect(row).toMatch(/<svg[^>]*aria-hidden="true"/)
        expect(row).toContain('stroke="currentColor"')
      }
    }
  })

  it('carries the version selector and every state action as menu rows', () => {
    const reviewHtml = renderMenu({ reviewing: true })
    expect(reviewHtml).toContain('回到写作')
    expect(reviewHtml).toContain('aria-label="版本 v1"')
    expect(reviewHtml).toContain('role="menuitem"')

    const writingHtml = renderMenu({ reviewing: false })
    expect(writingHtml).toContain('查看反馈')

    const runningHtml = renderMenu({
      running: true,
      reportAvailable: false,
      currentVersionId: null
    })
    expect(runningHtml).toContain('批改中 · 正文只读')
    expect(runningHtml).toContain('disabled=""')
  })

  it('no longer prefixes New document with a plus glyph', () => {
    const html = renderMenu()
    expect(html).toContain('新文档')
    expect(html).not.toContain('＋')
  })
})

describe('studio top bar controls', () => {
  it('gives the More actions trigger and the primary action the same control box', () => {
    const html = renderToStaticMarkup(
      <TopBar
        document={document}
        gate={{ minimum: 20, current: 100, remaining: 0, met: true }}
        onNewDocument={noop}
        running={false}
        reviewing={false}
        reportAvailable
        currentVersionId="v1"
        targetLanguage="en"
        onSelectVersion={noop}
        phase="settled"
        hasReport
        onStart={noop}
        onCancel={noop}
        onBackToWriting={noop}
        onViewFeedback={noop}
      />
    )
    const more = buttonTag(html, (tag) => tag.includes('aria-label="更多操作"'))
    const primary = buttonTag(html, (_tag, body) => body.includes('重新批改'))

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
    const html = renderToStaticMarkup(
      <TopBar
        document={document}
        gate={{ minimum: 20, current: 100, remaining: 0, met: true }}
        onNewDocument={noop}
        running={false}
        reviewing={false}
        reportAvailable
        currentVersionId="v1"
        targetLanguage="en"
        onSelectVersion={noop}
        phase="settled"
        hasReport
        onStart={noop}
        onCancel={noop}
        onBackToWriting={noop}
        onViewFeedback={noop}
      />
    )
    expect(html).toContain('<span class="max-[900px]:hidden">更多操作</span>')
  })
})
