import {
  drillCounts,
  type DrillAttempt,
  type DrillSession,
  type DrillSessionSummary,
  type ProfileSettings
} from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { DrillHistory, DrillHistoryDetail } from './drill-history'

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
  scenarios: [{ kind: 'preset', id: 'daily' }]
}

function summary(overrides: Partial<DrillSessionSummary> = {}): DrillSessionSummary {
  return {
    id: 'early',
    startedAt: '2026-11-18T04:00:00.000Z',
    endedAt: '2026-11-18T04:05:00.000Z',
    scope: { mode: 'weak-first' },
    chosenLength: 12,
    actualLength: 7,
    endedEarly: true,
    counts: { solved: 1, partial: 0, offTarget: 0, skipped: 0, hinted: 1, recorded: 1 },
    ...overrides
  }
}

function attempt(overrides: Partial<DrillAttempt> = {}): DrillAttempt {
  return {
    sourceEventId: 'e1',
    category: '时态',
    sentence: 'Yesterday I go to a coffee shop.',
    targetStart: 12,
    targetEnd: 14,
    instructionL1: '只改下划线那一处。',
    filedAt: '2026-11-18T04:00:00.000Z',
    documentTitle: 'A Late Latte',
    answer: 'Yesterday I went to a coffee shop.',
    status: 'judged',
    verdict: 'solved',
    noteL1: '改对了，意思没有变。',
    hintUsed: true,
    suggestedFix: 'went',
    explanationL1: '上周末的事用过去时。',
    answeredAt: '2026-11-18T04:01:00.000Z',
    ...overrides
  }
}

function session(): DrillSession {
  const attempts = [attempt()]
  return {
    schemaVersion: 1,
    id: 'early',
    profileId: 'p1',
    scope: { mode: 'weak-first' },
    chosenLength: 12,
    actualLength: 7,
    endedEarly: true,
    startedAt: '2026-11-18T04:00:00.000Z',
    endedAt: '2026-11-18T04:05:00.000Z',
    sourceEventIds: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'],
    counts: drillCounts(attempts),
    attempts
  }
}

const noop = (): void => {}

describe('DrillHistory', () => {
  it('renders the settled empty-state copy exactly', () => {
    const html = renderToStaticMarkup(
      <DrillHistory sessions={[]} error={false} onOpen={noop} onBack={noop} onRetry={noop} />
    )
    expect(html).toContain('还没有练习记录。完成一轮练习后，这里会保留每一轮。')
  })

  it('renders every row field, newest first, from the session summaries', () => {
    const html = renderToStaticMarkup(
      <DrillHistory
        sessions={[
          summary(),
          summary({
            id: 'capped',
            startedAt: '2025-11-10T04:00:00.000Z',
            endedAt: '2025-11-10T04:05:00.000Z',
            scope: { mode: 'pick', category: '时态' },
            endedEarly: false,
            counts: { solved: 2, partial: 1, offTarget: 1, skipped: 3, hinted: 0, recorded: 7 }
          })
        ]}
        error={false}
        onOpen={noop}
        onBack={noop}
        onRetry={noop}
      />
    )

    expect(html).toContain('常错优先')
    expect(html).toContain('自己挑 · 时态')
    expect(html).toContain('12 选 · 1 / 7 题')
    expect(html).toContain('12 选 · 7 题')
    expect(html).toMatch(/>1<\/span> 改对了/)
    expect(html).toMatch(/>2<\/span> 改对了/)
    expect(html).toMatch(/>1<\/span> 还差一点/)
    expect(html).toMatch(/>1<\/span> 意思变了/)
    expect(html).toMatch(/>3<\/span> 跳过/)
    expect(html).toContain('用了 1 次当时的解释')
    expect(html).toContain('没有打开当时的解释')
    expect(html.indexOf('2026')).toBeLessThan(html.indexOf('2025'))
  })

  it('reports a read failure with a retry instead of an empty history', () => {
    const html = renderToStaticMarkup(
      <DrillHistory sessions={null} error onOpen={noop} onBack={noop} onRetry={noop} />
    )
    expect(html).toContain('读不到练习记录。')
    expect(html).not.toContain('还没有练习记录。')
  })
})

describe('DrillHistoryDetail', () => {
  it('shows the recorded round read-only with only 返回练习记录', () => {
    const html = renderToStaticMarkup(
      <DrillHistoryDetail
        profile={profile}
        session={session()}
        error={false}
        onBack={noop}
        onRetry={noop}
      />
    )

    expect(html).toContain('已记录 1 题')
    expect(html).toContain('12 选 · 1 / 7 题')
    expect(html).toContain('这一轮都改对了。')
    expect(html).toContain('原句')
    expect(html).toContain('当时的建议')
    expect(html).toContain('改对了')
    expect(html).toContain('返回练习记录')
    expect(html).not.toContain('再练一轮')
    expect(html).not.toContain('回到错题本')
    expect(html).not.toContain('查看练习记录')
  })
})
