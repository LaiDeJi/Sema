import type { DocumentVersion } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { ReportPanel } from './report-panel'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const version: DocumentVersion = {
  id: 'v1',
  documentId: 'd1',
  reviewedAt: '2026-11-21T08:00:00.000Z',
  text: 'Last weekend I go to a coffee shop.',
  issues: [
    {
      id: 'i1',
      quote: 'go',
      start: 15,
      end: 17,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
  ],
  summaryL1: '整体清楚。',
  estimatedLevel: { framework: 'cefr', level: 'B1' },
  wordCount: 7,
  model: 'deepseek-chat',
  elapsedMs: 1200
}

function render(filedIssueCount: number | null): string {
  return renderToStaticMarkup(
    <ReportPanel
      version={version}
      l1="zh-Hans"
      targetLanguage="en"
      filedIssueCount={filedIssueCount}
      activeIssueId={null}
      categoryFilter={null}
      onCategoryFilter={() => undefined}
      seenCounts={null}
      showAllMarks
      onToggleMarks={() => undefined}
      focusCardToken={0}
      scrollCardToken={0}
      onActivate={() => undefined}
      onAnnounce={() => undefined}
    />
  )
}

describe('report filing line', () => {
  it('shows the live settle count, including zero on an unchanged re-run', () => {
    expect(render(0)).toContain('已自动记入错题本 · 0 条')
    expect(render(1)).toContain('已自动记入错题本 · 1 条')
  })

  it('hides the filing line on a historical report', () => {
    expect(render(null)).not.toContain('已自动记入错题本')
  })

  it('renders the quote and fix in the target script and the category in L1', () => {
    const html = render(1)
    expect(html).toContain('lang="en"')
    expect(html).toContain('lang="zh-Hans"')
  })
})
