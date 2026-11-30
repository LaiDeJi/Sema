import type { Document, DocumentVersion, RunState } from '@sema/shared'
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
  working: { type: 'doc' },
  versions: [version]
}

const failedRun: RunState = {
  runId: 'r1',
  profileId: 'p1',
  documentId: 'd1',
  mode: 'correctness',
  status: 'failed',
  issuesReceived: 0,
  elapsedMs: 900,
  slow: false,
  failure: { kind: 'invalid' },
  documentVersionId: null,
  issueCount: null,
  filedIssueCount: null
}

function render(input: {
  version: DocumentVersion | null
  reviewUnavailable?: boolean
  document?: Document | null
  wordCount?: number
  run?: RunState | null
}): string {
  return renderToStaticMarkup(
    <InspectorPane
      document={input.document ?? null}
      wordCount={input.wordCount ?? 6}
      run={input.run ?? null}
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
    expect(html).toContain('重新检查')
    expect(html).toContain('data-primary-action')
    expect(html).not.toContain('本轮小结')
    expect(html).not.toContain('用词')
  })

  it('renders the normal report when the stored review is valid', () => {
    const html = render({ version })
    expect(html).toContain('本轮小结')
    expect(html).toContain('用词')
    expect(html).not.toContain('这次批改暂不可用')
  })

  it('states the correctness scope and the completion summary', () => {
    const html = render({ version })
    expect(html).toContain('只报告明确的错误')
    expect(html).toContain('目标水平示范')
    expect(html).toContain('1')
    expect(html).toContain('个待修改')
    expect(html).toContain('完整检查')
  })

  it('offers Check again as the saved report summary action', () => {
    const html = render({ version })
    expect(html).toContain('重新检查')
    expect(html).toMatch(/<button[^>]*data-primary-action[^>]*>重新检查<\/button>/)
  })

  it('disables Check again below the practice minimum and explains why', () => {
    const html = render({ version, document, wordCount: 6 })
    expect(html).toContain('先写满 20 个词再获取反馈。还差 14 个。')
    expect(html).toMatch(/<button[^>]*data-primary-action[^>]*disabled=""[^>]*>重新检查<\/button>/)
  })

  it('names the failure state in the pane aria-label', () => {
    const html = render({ version: null, run: failedRun })
    expect(html).toContain('aria-label="反馈内容不可用"')
    expect(html).toContain('反馈内容不可用')
  })

  it('lists the prior issues a revision check resolved', () => {
    const html = render({
      version: {
        ...version,
        mode: 'correctness',
        reviewKind: 'revision',
        revisionOf: 'v0',
        resolvedIssues: [
          {
            id: 'i0',
            quote: 'go',
            start: 15,
            end: 17,
            category: '时态',
            suggestedFix: 'went',
            explanationL1: '上周末的事用过去时。'
          }
        ]
      }
    })
    expect(html).toContain('修订检查')
    expect(html).toContain('已解决 1 条上次的问题')
    expect(html).toContain('go')
  })

  it('shows the distinct empty-revision notice when prior issues are gone', () => {
    const html = render({
      version: {
        ...version,
        issues: [],
        mode: 'correctness',
        reviewKind: 'revision',
        revisionOf: 'v0',
        resolvedIssues: [version.issues[0]!]
      }
    })
    expect(html).toContain('上次检查的问题都已解决。这次检查没有发现新的错误。')
    expect(html).not.toContain('这次检查没有发现需要修改的错误。')
  })
})
