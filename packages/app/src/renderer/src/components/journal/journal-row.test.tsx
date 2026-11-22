import type { JournalIssueRow } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { JournalRow } from './journal-row'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const noop = (): void => {}

function row(overrides: Partial<JournalIssueRow> = {}): JournalIssueRow {
  return {
    eventId: 'e1',
    filedAt: '2026-11-18T04:00:00.000Z',
    issueId: 'i-e1',
    category: '时态',
    quote: 'go',
    suggestedFix: 'went',
    explanationL1: '上周末的事用过去时。',
    sentence: 'Last weekend I go to a shop.',
    sentenceStart: 0,
    sentenceEnd: 28,
    targetStart: 15,
    targetEnd: 17,
    documentId: 'd1',
    documentVersionId: 'v1',
    documentVersionLabel: 'v1',
    documentTitle: 'A Late Latte',
    documentKind: 'free',
    excluded: false,
    exclusion: null,
    practiceCount: 2,
    ...overrides
  }
}

function render(value: JournalIssueRow, expanded = false): string {
  return renderToStaticMarkup(
    <JournalRow
      row={value}
      l1="zh-Hans"
      locale="zh-CN"
      expanded={expanded}
      sourceMissing={false}
      openingSource={false}
      copied={false}
      secondOpinion={null}
      decisionBusy={false}
      onToggle={noop}
      onOpenSource={noop}
      onPracticeCategory={noop}
      onCopyFix={noop}
      onStartSecondOpinion={noop}
      onCancelSecondOpinion={noop}
      onExclude={noop}
      onKeep={noop}
      onUnexclude={noop}
    />
  )
}

describe('journal practice mark', () => {
  it('renders 练过 n 次 in the collapsed meta line, after the category and a dot', () => {
    const html = render(row())

    expect(html).toContain('练过 2 次')
    const between = html.slice(html.indexOf('时态'), html.indexOf('练过 2 次'))
    expect(between).toContain('·')
    // Quiet text, never a pill or a coloured state.
    expect(html).toMatch(/<span class="[^"]*text-\[9\.5px\][^"]*text-ink-3[^"]*">练过 2 次<\/span>/)
    // The mark sits in the meta line, before the quote.
    expect(html.indexOf('练过 2 次')).toBeLessThan(html.indexOf('>go<'))
  })

  it('keeps the mark on an excluded row', () => {
    const html = render(
      row({
        excluded: true,
        exclusion: { outcome: 'agreed', reasonL1: null, at: '2026-11-19T04:00:00.000Z' }
      })
    )

    expect(html).toContain('练过 2 次')
    expect(html).toContain('已排除')
  })

  it('renders nothing when the event was never practiced', () => {
    expect(render(row({ practiceCount: 0 }))).not.toContain('练过')
  })
})
