import type { DocumentVersion, Issue } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { IssueDiscussion } from './issue-discussion'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const issue: Issue = {
  id: 'i1',
  quote: 'go',
  start: 15,
  end: 17,
  category: '时态',
  suggestedFix: 'went',
  explanationL1: '上周末的事用过去时。'
}

const version: DocumentVersion = {
  id: 'v1',
  documentId: 'd1',
  reviewedAt: '2026-11-21T08:00:00.000Z',
  text: 'Last weekend I go to a coffee shop.',
  issues: [issue],
  summaryL1: '整体清楚。',
  estimatedLevel: { framework: 'cefr', level: 'B1' },
  wordCount: 7,
  model: 'deepseek-chat',
  elapsedMs: 1200,
  discussions: {
    i1: {
      messages: [
        {
          id: 'm1',
          role: 'user',
          text: '为什么这里用 went？',
          createdAt: '2026-11-21T08:10:00.000Z'
        },
        {
          id: 'm2',
          role: 'assistant',
          text: '因为 last weekend 指过去的时间。',
          createdAt: '2026-11-21T08:11:00.000Z'
        }
      ]
    }
  }
}

function render(): string {
  return renderToStaticMarkup(
    <IssueDiscussion
      profileId="p1"
      documentId="d1"
      version={version}
      issue={issue}
      l1="zh-Hans"
      onHide={() => undefined}
      onRefreshDocument={() => undefined}
      onCheckConnection={() => undefined}
    />
  )
}

describe('saved follow-up thread', () => {
  it('renders the persisted question and answer when opened', () => {
    const html = render()
    expect(html).toContain('为什么这里用 went？')
    expect(html).toContain('因为 last weekend 指过去的时间。')
    expect(html).toContain('收起')
    expect(html).toContain('针对这一条继续提问')
    expect(html).toContain('发送')
  })

  it('never shows a retry once the latest question has an answer', () => {
    const html = render()
    expect(html).not.toContain('>重试<')
  })
})
