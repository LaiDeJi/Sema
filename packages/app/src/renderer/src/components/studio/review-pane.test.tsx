import type { Document, DocumentVersion, Issue, ProfileSettings } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { ReviewPane } from './review-pane'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const profile: ProfileSettings = {
  schemaVersion: 1,
  id: 'p1',
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-CN',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: []
}

function issue(id: string, quote: string, start: number, end: number): Issue {
  return {
    id,
    quote,
    start,
    end,
    category: '时态',
    suggestedFix: 'went',
    explanationL1: '上周末的事用过去时。'
  }
}

function versionOf(text: string, issues: Issue[]): DocumentVersion {
  return {
    id: 'v1',
    documentId: 'd1',
    reviewedAt: '2026-11-21T08:00:00.000Z',
    text,
    issues,
    summaryL1: '整体清楚。',
    estimatedLevel: { framework: 'cefr', level: 'B1' },
    wordCount: 7,
    model: 'deepseek-chat',
    elapsedMs: 1200
  }
}

function documentOf(version: DocumentVersion): Document {
  return {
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
}

function render(
  version: DocumentVersion,
  activeIssueId: string | null,
  showAllMarks = true
): string {
  return renderToStaticMarkup(
    <ReviewPane
      document={documentOf(version)}
      version={version}
      profile={profile}
      activeIssueId={activeIssueId}
      showAllMarks={showAllMarks}
      scrollMarkToken={0}
      onActivate={() => undefined}
    />
  )
}

function numberCount(html: string): number {
  return html.match(/class="review-mark-number"/g)?.length ?? 0
}

describe('review mark order numbers', () => {
  it('shows zero-padded numbers in document order, not array order', () => {
    const html = render(
      versionOf('I go to school yesterday.', [
        issue('later', 'yesterday', 15, 24),
        issue('earlier', 'go', 2, 4)
      ]),
      null
    )

    expect(html).toContain('go<sup')
    expect(html).toContain('>01</sup>')
    expect(html).toContain('yesterday<sup')
    expect(html).toContain('>02</sup>')
    expect(numberCount(html)).toBe(2)
  })

  it('hides the number from the accessible name', () => {
    const html = render(versionOf('I go home.', [issue('i1', 'go', 2, 4)]), 'i1')

    expect(html).toContain('aria-label="第 1 处，时态：go"')
    expect(html).toMatch(/<sup aria-hidden="true" class="review-mark-number">01<\/sup>/)
  })

  it('keeps document-wide numbering when only the active mark is shown', () => {
    const version = versionOf('I go home yesterday.', [
      issue('i1', 'go', 2, 4),
      issue('i2', 'home', 5, 9),
      issue('i3', 'yesterday', 10, 19)
    ])
    const html = render(version, 'i3', false)

    expect(html).toContain('yesterday<sup')
    expect(html).toContain('>03</sup>')
    expect(html).not.toContain('>01</sup>')
    expect(html).not.toContain('>02</sup>')
    expect(html.match(/class="review-mark"/g)?.length).toBe(1)
    expect(numberCount(html)).toBe(1)
  })

  it('numbers a multiline issue only once, on its first fragment', () => {
    const version = versionOf('one two\nthree four', [issue('i1', 'two\nthree', 4, 13)])
    const html = render(version, 'i1')

    expect(html).toContain('two<sup')
    expect(html).toContain('>01</sup>')
    expect(html).not.toContain('three<sup')
    expect(numberCount(html)).toBe(1)
    expect(html.match(/class="review-mark"/g)?.length).toBe(2)
  })
})
