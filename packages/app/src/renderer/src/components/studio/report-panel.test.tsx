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
    },
    {
      id: 'i2',
      quote: 'a',
      start: 21,
      end: 22,
      category: '冠词',
      suggestedFix: 'the',
      explanationL1: '这里指具体的一家店，用定冠词。'
    }
  ],
  summaryL1: '整体清楚。',
  estimatedLevel: { framework: 'cefr', level: 'B1' },
  wordCount: 7,
  model: 'deepseek-chat',
  elapsedMs: 1200
}

/** Class attributes of the outer card rows, in document order. */
function listItemClasses(html: string): string[] {
  return [...html.matchAll(/<li[^>]*class="([^"]*)"/g)].map((match) => match[1] ?? '')
}

/** Class attributes of the card buttons, keyed by their issue id. */
function cardButtonClasses(html: string): Record<string, string> {
  const classes: Record<string, string> = {}
  for (const match of html.matchAll(/<button[^>]*data-issue-id="([^"]+)"[^>]*>/g)) {
    classes[match[1] ?? ''] = match[0].match(/class="([^"]*)"/)?.[1] ?? ''
  }
  return classes
}

function render(filedIssueCount: number | null, activeIssueId: string | null = null): string {
  return renderToStaticMarkup(
    <ReportPanel
      version={version}
      profileId="p1"
      documentId="d1"
      l1="zh-Hans"
      targetLanguage="en"
      filedIssueCount={filedIssueCount}
      activeIssueId={activeIssueId}
      categoryFilter={null}
      onCategoryFilter={() => undefined}
      seenCounts={null}
      showAllMarks
      onToggleMarks={() => undefined}
      focusCardToken={0}
      scrollCardToken={0}
      onActivate={() => undefined}
      onAnnounce={() => undefined}
      onRefreshDocument={() => undefined}
      onCheckConnection={() => undefined}
    />
  )
}

describe('report filing line', () => {
  it('shows the live settle count, including zero on an unchanged re-run', () => {
    expect(render(0)).toContain('已自动记入错题本 · 0 条')
    expect(render(1)).toContain('已自动记入错题本 · 1 条')
    expect(render(1)).toContain('显示全部标记')
  })

  it('hides the filing line on a historical report', () => {
    expect(render(null)).not.toContain('已自动记入错题本')
  })

  it('renders the quote and fix in the target script and the category in L1', () => {
    const html = render(1)
    expect(html).toContain('lang="en"')
    expect(html).toContain('lang="zh-Hans"')
  })

  it('shows Ask beside Copy but keeps the thread and composer hidden until asked', () => {
    const html = render(null, 'i1')
    expect(html).toContain('复制')
    expect(html).toContain('追问')
    expect(html).not.toContain('针对这一条继续提问')
    expect(html).not.toContain('>发送<')
  })
})

describe('review explanations', () => {
  it('shows every explanation with no active issue, in L1 prose', () => {
    const html = render(1)
    expect(html).toMatch(/<p lang="zh-Hans" dir="ltr"[^>]*>上周末的事用过去时。<\/p>/)
    expect(html).toMatch(/<p lang="zh-Hans" dir="ltr"[^>]*>这里指具体的一家店，用定冠词。<\/p>/)
  })

  it('keeps every explanation visible when one issue is active', () => {
    const html = render(1, 'i1')
    expect(html).toContain('上周末的事用过去时。')
    expect(html).toContain('这里指具体的一家店，用定冠词。')
  })

  it('cards carry no explanation disclosure ARIA', () => {
    const html = render(1, 'i1')
    expect(html).not.toContain('aria-controls')
    expect(html).not.toContain('issue-explanation-')
    const cardButtons = html.match(/<li[^>]*><div[^>]*><button[^>]*>/g) ?? []
    expect(cardButtons).toHaveLength(2)
    expect(cardButtons.every((tag) => !tag.includes('aria-expanded'))).toBe(true)
  })

  it('marks the selected card as pressed and addressable', () => {
    const html = render(1, 'i1')
    expect(html).toMatch(/data-issue-id="i1" data-active="true" aria-pressed="true"/)
    expect(html).toContain('data-issue-id="i2" data-active="false"')
  })
})

describe('selected card styling', () => {
  it('highlights the selected row with an accent border on the same background', () => {
    const [active, inactive] = listItemClasses(render(1, 'i1'))
    expect(active).toContain('border-accent')
    expect(active).not.toContain('border-line-strong')
    expect(active).toContain('bg-card/60')
    expect(inactive).toContain('bg-card/60')
    expect(inactive).not.toContain('border-accent')
  })

  it('gives the selected button no unconditional background fill', () => {
    const buttons = cardButtonClasses(render(1, 'i1'))
    const selected = buttons['i1'] ?? ''
    const other = buttons['i2'] ?? ''
    // hover:bg-hover is a hover variant; a bare bg-hover token would always fill.
    expect(selected).not.toMatch(/(?:^|\s)bg-hover(?:\s|$)/)
    expect(other).not.toMatch(/(?:^|\s)bg-hover(?:\s|$)/)
    expect(selected).toContain('hover:bg-hover')
    expect(selected).toContain('focus-visible:outline-accent')
  })
})
