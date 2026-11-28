import type { DocumentVersion } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { InspectorPane } from './inspector-pane'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const version: DocumentVersion = {
  id: 'v1',
  documentId: 'd1',
  reviewedAt: '2026-11-28T08:11:27.000Z',
  text: 'What a Library Owes Its Neighbors',
  issues: [
    {
      id: 'i1',
      quote: 'Owes',
      start: 7,
      end: 11,
      category: '用词',
      suggestedFix: 'offers',
      explanationL1: '这里用 offer 更自然。'
    }
  ],
  summaryL1: '整体清楚。',
  estimatedLevel: { framework: 'cefr', level: 'B1' },
  wordCount: 6,
  model: 'hy4-flash-free',
  elapsedMs: 4200
}

function render(input: { version: DocumentVersion | null; reviewUnavailable?: boolean }): string {
  return renderToStaticMarkup(
    <InspectorPane
      document={null}
      wordCount={6}
      run={null}
      version={input.version}
      reviewUnavailable={input.reviewUnavailable}
      profileId="p1"
      documentId="d1"
      l1="zh-Hans"
      targetLanguage="en"
      activeIssueId={null}
      categoryFilter={null}
      onCategoryFilter={() => undefined}
      seenCounts={null}
      showAllMarks
      onToggleMarks={() => undefined}
      focusCardToken={0}
      scrollCardToken={0}
      onActivate={() => undefined}
      onStart={() => undefined}
      onCheckConnection={() => undefined}
      onRefreshDocument={() => undefined}
    />
  )
}

describe('inspector unavailable review', () => {
  it('shows the unavailable state and the existing Review again action', () => {
    const html = render({ version: null, reviewUnavailable: true })
    expect(html).toContain('这次批改暂不可用')
    expect(html).toContain('正文没有改动')
    expect(html).toContain('重新批改')
    expect(html).not.toContain('本轮小结')
    expect(html).not.toContain('用词')
  })

  it('renders the normal report when the stored review is valid', () => {
    const html = render({ version })
    expect(html).toContain('本轮小结')
    expect(html).toContain('用词')
    expect(html).not.toContain('这次批改暂不可用')
  })
})
