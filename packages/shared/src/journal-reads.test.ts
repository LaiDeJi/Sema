import { describe, expect, it } from 'vitest'
import type { Document } from './documents'
import {
  buildReviewRetractionJournalEvent,
  type JournalEvent,
  type JournalExclusionEvent,
  type JournalIssueEvent,
  type JournalIssueRetractionEvent,
  type JournalIssueRevisionEvent
} from './journal'
import {
  filterJournalRows,
  groupJournalRows,
  journalCount,
  journalRows,
  journalStats,
  journalTopCategories,
  resolveJournalSource
} from './journal-reads'
import { levelImpressions } from './level-impressions'

const filedAt = '2026-11-20T09:00:00.000Z'
const sentence = 'Last weekend I go to a shop.'

function issueEvent(
  id: string,
  overrides: Partial<JournalIssueEvent> = {},
  category = '时态'
): JournalIssueEvent {
  return {
    v: 1,
    id,
    kind: 'issue',
    profileId: 'p1',
    documentId: 'd1',
    documentVersionId: 'v1',
    documentTitle: 'A Late Latte',
    documentKind: 'free',
    filedAt,
    source: 'feedback',
    sentence,
    sentenceStart: 10,
    sentenceEnd: 38,
    targetStart: 15,
    targetEnd: 17,
    issue: {
      id: `i-${id}`,
      quote: 'go',
      start: 25,
      end: 27,
      category,
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    },
    ...overrides
  }
}

function exclusionEvent(
  id: string,
  targetEventId: string,
  action: 'exclude' | 'undo',
  overrides: Partial<JournalExclusionEvent> = {}
): JournalExclusionEvent {
  return {
    v: 1,
    id,
    kind: 'exclusion',
    profileId: 'p1',
    documentId: 'd1',
    filedAt,
    source: 'feedback',
    targetEventId,
    action,
    ...(action === 'exclude' ? { outcome: 'agreed' as const } : {}),
    at: filedAt,
    ...overrides
  }
}

function revisionEvent(
  id: string,
  targetEventId: string,
  issue: Partial<JournalIssueEvent['issue']> = {}
): JournalIssueRevisionEvent {
  return {
    v: 1,
    id,
    kind: 'issue_revision',
    profileId: 'p1',
    documentId: 'd1',
    documentVersionId: 'v1',
    filedAt: '2026-11-21T09:00:00.000Z',
    source: 'feedback',
    targetEventId,
    issue: {
      ...issueEvent(targetEventId).issue,
      ...issue
    }
  }
}

function retractionEvent(id: string, targetEventId: string): JournalIssueRetractionEvent {
  return {
    v: 1,
    id,
    kind: 'issue_retraction',
    profileId: 'p1',
    documentId: 'd1',
    documentVersionId: 'v1',
    filedAt: '2026-11-21T09:00:00.000Z',
    source: 'feedback',
    targetEventId
  }
}

function levelEvent(id: string, at = filedAt): JournalEvent {
  return {
    v: 1,
    id,
    kind: 'level',
    profileId: 'p1',
    documentId: 'd1',
    documentVersionId: 'v1',
    filedAt: at,
    source: 'feedback',
    framework: 'cefr',
    level: 'B1'
  }
}

function reviewRetractionEvent(
  id: string,
  targetEventIds: string[],
  overrides: Partial<ReturnType<typeof buildReviewRetractionJournalEvent>> = {}
) {
  return {
    ...buildReviewRetractionJournalEvent({
      id,
      profileId: 'p1',
      documentId: 'd1',
      documentVersionId: 'v1',
      filedAt,
      targetEventIds,
      invalidFields: ['summaryL1']
    }),
    ...overrides
  }
}

/** A local wall-clock time as ISO, so bucket membership is timezone-stable. */
function localIso(year: number, monthIndex: number, day: number, hour = 12): string {
  return new Date(year, monthIndex, day, hour).toISOString()
}

const now = new Date(2026, 10, 21, 12)

function documentFixture(): Document {
  const source = issueEvent('e1')
  return {
    schemaVersion: 1,
    id: 'd1',
    meta: {
      title: 'A Late Latte',
      kind: 'free',
      targetWords: 100,
      unit: 'word',
      createdAt: filedAt,
      updatedAt: filedAt
    },
    working: { type: 'doc', content: [{ type: 'paragraph' }] },
    versions: [
      {
        id: 'v1',
        documentId: 'd1',
        reviewedAt: filedAt,
        text: sentence,
        issues: [source.issue],
        summaryL1: '整体清楚。',
        estimatedLevel: { framework: 'cefr', level: 'B1' },
        wordCount: 6,
        model: 'deepseek-chat',
        elapsedMs: 4200
      }
    ]
  }
}

describe('journal rows', () => {
  it('turns issue events into rows and never renders a level event', () => {
    const rows = journalRows([issueEvent('e1'), levelEvent('l1')], { e1: 2 })

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      eventId: 'e1',
      issueId: 'i-e1',
      category: '时态',
      quote: 'go',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。',
      sentence,
      sentenceStart: 10,
      sentenceEnd: 38,
      targetStart: 15,
      targetEnd: 17,
      documentId: 'd1',
      documentVersionId: 'v1',
      documentTitle: 'A Late Latte',
      documentKind: 'free',
      excluded: false,
      exclusion: null,
      practiceCount: 2
    })
  })

  it('applies the last exclusion decision per target and keeps the outcome slot', () => {
    const rows = journalRows(
      [
        issueEvent('e1'),
        issueEvent('e2', { filedAt: '2026-11-19T09:00:00.000Z' }),
        exclusionEvent('x1', 'e1', 'exclude', {
          outcome: 'disagreed',
          reasonL1: '这里用过去时也对。'
        }),
        exclusionEvent('x2', 'e1', 'undo'),
        exclusionEvent('x3', 'e2', 'exclude', { outcome: 'unavailable' })
      ],
      {}
    )

    const byId = new Map(rows.map((row) => [row.eventId, row]))
    expect(byId.get('e1')).toMatchObject({ excluded: false, exclusion: null, practiceCount: 0 })
    expect(byId.get('e2')).toMatchObject({
      excluded: true,
      exclusion: {
        outcome: 'unavailable',
        reasonL1: null,
        at: filedAt
      }
    })
  })

  it('keeps the practice count on an excluded row', () => {
    const rows = journalRows(
      [issueEvent('e1'), exclusionEvent('x1', 'e1', 'exclude', { outcome: 'agreed' })],
      { e1: 3 }
    )

    expect(rows[0]).toMatchObject({ excluded: true, practiceCount: 3 })
  })

  it('never lets the practice count change the journal order', () => {
    const rows = journalRows(
      [
        issueEvent('older', { filedAt: '2026-11-10T09:00:00.000Z' }),
        issueEvent('newer', { filedAt: '2026-11-18T09:00:00.000Z' })
      ],
      { older: 9, newer: 1 }
    )

    expect(rows.map((row) => row.eventId)).toEqual(['newer', 'older'])
  })

  it('counts non-excluded issues, excluded records, and settled reviews all-time', () => {
    const events: JournalEvent[] = [
      issueEvent('e1'),
      issueEvent('e2'),
      issueEvent('e3', { filedAt: '2026-10-02T09:00:00.000Z' }),
      levelEvent('l1'),
      levelEvent('l2'),
      exclusionEvent('x1', 'e2', 'exclude', { outcome: 'agreed' }),
      exclusionEvent('x2', 'e3', 'exclude', { outcome: 'disagreed' }),
      exclusionEvent('x3', 'e3', 'undo')
    ]

    expect(journalCount(events)).toEqual({ issues: 2, excluded: 1, reviews: 2 })
  })

  it('reconstructs 8 weeks as local Monday-start buckets with a partial current week', () => {
    const events: JournalEvent[] = [
      issueEvent('e1', { filedAt: localIso(2026, 10, 18) }, '时态'),
      issueEvent('e2', { filedAt: localIso(2026, 10, 10) }, '时态'),
      issueEvent('e3', { filedAt: localIso(2026, 9, 6) }, '用词'),
      issueEvent('e4', { filedAt: localIso(2026, 8, 29) }, '用词'),
      issueEvent('e5', { filedAt: localIso(2026, 8, 20) }, '时态'),
      issueEvent('e6', { filedAt: localIso(2026, 4, 20) }, '时态'),
      levelEvent('l1', localIso(2026, 10, 20)),
      levelEvent('l2', localIso(2026, 9, 25)),
      levelEvent('l3', localIso(2026, 4, 10)),
      exclusionEvent('x1', 'e2', 'exclude', { outcome: 'agreed' })
    ]

    const stats = journalStats(events, '8w', now)

    expect(stats.range).toBe('8w')
    expect(stats.totals).toEqual({ issues: 5, excluded: 1, reviews: 3 })
    expect(stats.rangeTotal).toBe(3)
    expect(stats.rangeExcluded).toBe(1)
    expect(stats.reviews).toBe(2)
    expect(stats.buckets).toHaveLength(8)
    expect(stats.buckets[0]).toMatchObject({
      key: '2026-09-28',
      start: new Date(2026, 8, 28).toISOString(),
      end: new Date(2026, 9, 5).toISOString(),
      partial: false,
      count: 1
    })
    expect(stats.buckets[7]).toMatchObject({
      key: '2026-11-16',
      start: new Date(2026, 10, 16).toISOString(),
      end: new Date(2026, 10, 23).toISOString(),
      partial: true,
      count: 1
    })
    expect(stats.categories).toEqual([
      { category: '用词', count: 2, bucketCounts: [1, 1, 0, 0, 0, 0, 0, 0] },
      { category: '时态', count: 1, bucketCounts: [0, 0, 0, 0, 0, 0, 0, 1] }
    ])
    expect(stats.other).toEqual({ categories: 0, count: 0 })
  })

  it('reconstructs 6 months as calendar months and all as every month with events', () => {
    const events: JournalEvent[] = [
      issueEvent('e1', { filedAt: localIso(2026, 10, 18) }, '时态'),
      issueEvent('e3', { filedAt: localIso(2026, 9, 6) }, '用词'),
      issueEvent('e4', { filedAt: localIso(2026, 8, 29) }, '用词'),
      issueEvent('e5', { filedAt: localIso(2026, 8, 20) }, '时态'),
      issueEvent('e6', { filedAt: localIso(2026, 4, 20) }, '时态'),
      levelEvent('l1', localIso(2026, 10, 20)),
      levelEvent('l2', localIso(2026, 8, 25)),
      levelEvent('l3', localIso(2026, 4, 10))
    ]

    const sixMonths = journalStats(events, '6m', now)
    expect(sixMonths.buckets.map((bucket) => bucket.key)).toEqual([
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11'
    ])
    expect(sixMonths.buckets.map((bucket) => bucket.partial)).toEqual([
      false,
      false,
      false,
      false,
      false,
      true
    ])
    expect(sixMonths.buckets.map((bucket) => bucket.count)).toEqual([0, 0, 0, 2, 1, 1])
    expect(sixMonths.categories).toEqual([
      { category: '时态', count: 2, bucketCounts: [0, 0, 0, 1, 0, 1] },
      { category: '用词', count: 2, bucketCounts: [0, 0, 0, 1, 1, 0] }
    ])
    expect(sixMonths.reviews).toBe(2)

    const all = journalStats(events, 'all', now)
    expect(all.buckets.map((bucket) => bucket.key)).toEqual([
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11'
    ])
    expect(all.buckets[0]).toMatchObject({
      key: '2026-05',
      start: new Date(2026, 4, 1).toISOString(),
      end: new Date(2026, 5, 1).toISOString(),
      partial: false,
      count: 1
    })
    expect(all.buckets.at(-1)?.partial).toBe(true)
    expect(all.reviews).toBe(3)
    expect(all.categories).toEqual([
      { category: '时态', count: 3, bucketCounts: [1, 0, 0, 0, 1, 0, 1] },
      { category: '用词', count: 2, bucketCounts: [0, 0, 0, 0, 1, 1, 0] }
    ])
  })

  it('returns quiet fixed buckets for an empty profile', () => {
    const stats = journalStats([], '8w', now)
    expect(stats.totals).toEqual({ issues: 0, excluded: 0, reviews: 0 })
    expect(stats.rangeTotal).toBe(0)
    expect(stats.rangeExcluded).toBe(0)
    expect(stats.reviews).toBe(0)
    expect(stats.buckets).toHaveLength(8)
    expect(stats.buckets.every((bucket) => bucket.count === 0)).toBe(true)
    expect(stats.buckets.at(-1)?.partial).toBe(true)
    expect(stats.categories).toEqual([])
    expect(stats.other).toEqual({ categories: 0, count: 0 })
    expect(journalStats([], 'all', now).buckets.map((bucket) => bucket.key)).toEqual(['2026-11'])
  })

  it('leaves excluded records out of buckets, categories, and top categories', () => {
    const events: JournalEvent[] = [
      issueEvent('e1', { filedAt: localIso(2026, 10, 18) }, '时态'),
      issueEvent('e2', { filedAt: localIso(2026, 10, 17) }, '时态'),
      issueEvent('e3', { filedAt: localIso(2026, 10, 16) }, '时态'),
      exclusionEvent('x1', 'e2', 'exclude', { outcome: 'agreed' }),
      exclusionEvent('x2', 'e3', 'exclude', { outcome: 'disagreed' }),
      exclusionEvent('x3', 'e3', 'undo')
    ]

    const stats = journalStats(events, '8w', now)
    expect(stats.rangeTotal).toBe(2)
    expect(stats.rangeExcluded).toBe(1)
    expect(stats.buckets.at(-1)?.count).toBe(2)
    expect(stats.categories).toEqual([
      { category: '时态', count: 2, bucketCounts: [0, 0, 0, 0, 0, 0, 0, 2] }
    ])
    expect(journalTopCategories(events, now)).toEqual({
      categories: [{ category: '时态', count: 2 }]
    })
  })

  it('groups the exact trimmed category and ranks by count then recency', () => {
    const events: JournalEvent[] = [
      issueEvent('e1', { filedAt: localIso(2026, 10, 18) }, '时态'),
      issueEvent('e2', { filedAt: localIso(2026, 10, 17) }, ' 时态 '),
      issueEvent('e3', { filedAt: localIso(2026, 10, 16) }, '用词'),
      issueEvent('e4', { filedAt: localIso(2026, 10, 15) }, '用词'),
      issueEvent('e5', { filedAt: localIso(2026, 10, 2) }, '标点'),
      issueEvent('e6', { filedAt: localIso(2026, 9, 1) }, '介词'),
      issueEvent('e7', { filedAt: localIso(2026, 9, 2) }, '搭配'),
      issueEvent('e8', { filedAt: localIso(2026, 9, 3) }, '语序'),
      issueEvent('e9', { filedAt: localIso(2026, 9, 4) }, '冠词'),
      issueEvent('e10', { filedAt: localIso(2026, 9, 5) }, '拼写')
    ]

    const stats = journalStats(events, '8w', now)
    expect(stats.categories.map((row) => [row.category, row.count])).toEqual([
      ['时态', 2],
      ['用词', 2],
      ['标点', 1],
      ['拼写', 1],
      ['冠词', 1],
      ['语序', 1],
      ['搭配', 1],
      ['介词', 1]
    ])
    expect(stats.other).toEqual({ categories: 2, count: 2 })
  })

  it('keeps a category filtered exactly and lets a free-text query span its fields', () => {
    const events: JournalEvent[] = [
      issueEvent('e1', { filedAt: localIso(2026, 10, 18) }, '时态'),
      issueEvent('e2', { filedAt: localIso(2026, 10, 17) }, '时态'),
      issueEvent('e3', { filedAt: localIso(2026, 10, 16) }, '用词')
    ]
    const rows = journalRows(events)
    expect(filterJournalRows(rows, { category: '时态' }).map((row) => row.eventId)).toEqual([
      'e1',
      'e2'
    ])
    expect(filterJournalRows(rows, { category: '时' })).toEqual([])
    expect(filterJournalRows(rows, { query: 'went' }).map((row) => row.eventId)).toEqual([
      'e1',
      'e2',
      'e3'
    ])
    expect(filterJournalRows(rows, { query: '上周末' }).map((row) => row.eventId)).toEqual([
      'e1',
      'e2',
      'e3'
    ])
    expect(filterJournalRows(rows, { query: '用词' }).map((row) => row.eventId)).toEqual(['e3'])
    expect(filterJournalRows(rows, { query: 'A LATE LATTE' })).toHaveLength(3)
    expect(filterJournalRows(rows, { query: 'nothing here' })).toEqual([])
  })

  it('groups by local month, newest first', () => {
    const rows = journalRows([
      issueEvent('e1', { filedAt: localIso(2026, 10, 18) }),
      issueEvent('e2', { filedAt: localIso(2026, 10, 2) }),
      issueEvent('e3', { filedAt: localIso(2026, 9, 16) }),
      issueEvent('e4', { filedAt: localIso(2026, 8, 16) })
    ])

    expect(groupJournalRows(rows, 'time')).toEqual([
      { key: '2026-11', kind: 'month', year: 2026, month: 11, count: 2, rows: [rows[0], rows[1]] },
      { key: '2026-10', kind: 'month', year: 2026, month: 10, count: 1, rows: [rows[2]] },
      { key: '2026-09', kind: 'month', year: 2026, month: 9, count: 1, rows: [rows[3]] }
    ])
  })

  it('groups by exact category, ranked by count then recency', () => {
    const rows = journalRows([
      issueEvent('e1', { filedAt: localIso(2026, 10, 18) }, '时态'),
      issueEvent('e2', { filedAt: localIso(2026, 10, 17) }, '时态'),
      issueEvent('e3', { filedAt: localIso(2026, 10, 16) }, '用词'),
      issueEvent('e4', { filedAt: localIso(2026, 10, 15) }, '用词'),
      issueEvent('e5', { filedAt: localIso(2026, 9, 1) }, '介词')
    ])

    const groups = groupJournalRows(rows, 'category')
    expect(groups.map((group) => [group.key, group.count])).toEqual([
      ['时态', 2],
      ['用词', 2],
      ['介词', 1]
    ])
    expect(groups[0]?.rows.map((row) => row.eventId)).toEqual(['e1', 'e2'])
    expect(groups[0]?.kind).toBe('category')
  })

  it('returns the 8-week canonical top categories, names and counts only, limit 3', () => {
    const events: JournalEvent[] = [
      issueEvent('e1', { filedAt: localIso(2026, 10, 18) }, '时态'),
      issueEvent('e2', { filedAt: localIso(2026, 10, 17) }, '时态'),
      issueEvent('e3', { filedAt: localIso(2026, 10, 16) }, '时态'),
      issueEvent('e4', { filedAt: localIso(2026, 10, 15) }, '用词'),
      issueEvent('e5', { filedAt: localIso(2026, 10, 14) }, '用词'),
      issueEvent('e6', { filedAt: localIso(2026, 10, 13) }, '标点'),
      issueEvent('e7', { filedAt: localIso(2026, 8, 10) }, '介词'),
      issueEvent('e8', { filedAt: localIso(2026, 4, 10) }, '介词'),
      exclusionEvent('x1', 'e7', 'exclude', { outcome: 'agreed' })
    ]

    expect(journalTopCategories(events, now)).toEqual({
      categories: [
        { category: '时态', count: 3 },
        { category: '用词', count: 2 },
        { category: '标点', count: 1 }
      ]
    })
    expect(journalTopCategories(events, now, 2)).toEqual({
      categories: [
        { category: '时态', count: 3 },
        { category: '用词', count: 2 }
      ]
    })
  })

  it('resolves the exact document version and issue, never a fuzzy match', () => {
    const document = documentFixture()
    expect(resolveJournalSource(document, 'v1', 'i-e1')).toMatchObject({
      available: true,
      version: { id: 'v1' },
      issue: { id: 'i-e1' }
    })
    expect(resolveJournalSource(document, 'v1', 'missing')).toEqual({
      available: false,
      reason: 'issue-missing'
    })
    expect(resolveJournalSource(document, 'missing', 'i-e1')).toEqual({
      available: false,
      reason: 'version-missing'
    })
    expect(resolveJournalSource(null, 'v1', 'i-e1')).toEqual({
      available: false,
      reason: 'document-missing'
    })
  })

  it('resolves only the current report’s exact issue id, never a filed snapshot', () => {
    const document = documentFixture()
    const start = sentence.indexOf('shop')
    const snapshot = {
      ...issueEvent('e-old').issue,
      id: 'i-old',
      quote: 'shop',
      start,
      end: start + 4
    }

    expect(resolveJournalSource(document, 'v1', 'i-old')).toEqual({
      available: false,
      reason: 'issue-missing'
    })
    // The removed issue event stays in the ledger, but it is not current.
    expect(snapshot.id).toBe('i-old')
  })

  it('never opens an invalid stored version as a journal detail', () => {
    const document = documentFixture()
    const invalid = {
      ...document,
      versions: [{ ...document.versions[0]!, summaryL1: 'test' }]
    }

    expect(resolveJournalSource(invalid, 'v1', 'i-e1')).toEqual({
      available: false,
      reason: 'invalid-report'
    })
  })

  it('keeps the latest outcome when an excluded row is excluded again', () => {
    const rows = journalRows(
      [
        issueEvent('e1'),
        exclusionEvent('x1', 'e1', 'exclude', { outcome: 'disagreed' }),
        exclusionEvent('x2', 'e1', 'undo'),
        exclusionEvent('x3', 'e1', 'exclude', {
          outcome: 'agreed',
          reasonL1: '复核认为不是错误。'
        })
      ],
      {}
    )

    expect(rows[0]).toMatchObject({
      excluded: true,
      exclusion: {
        outcome: 'agreed',
        reasonL1: '复核认为不是错误。',
        at: filedAt
      }
    })
  })

  it('projects a correction revision without adding an occurrence', () => {
    const events = [
      issueEvent('e1'),
      revisionEvent('r1', 'e1', {
        suggestedFix: 'went over',
        explanationL1: '这里强调“去”这个动作。'
      })
    ]

    const rows = journalRows(events)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      eventId: 'e1',
      issueId: 'i-e1',
      suggestedFix: 'went over',
      explanationL1: '这里强调“去”这个动作。'
    })
    expect(journalCount(events)).toEqual({ issues: 1, excluded: 0, reviews: 0 })
    expect(journalStats(events, 'all', now).categories).toEqual([
      expect.objectContaining({ category: '时态', count: 1 })
    ])
  })

  it('keeps an exclusion on the stable event id through a revision', () => {
    const events = [
      issueEvent('e1'),
      exclusionEvent('x1', 'e1', 'exclude', { outcome: 'agreed' }),
      revisionEvent('r1', 'e1', { suggestedFix: 'went over' })
    ]

    expect(journalRows(events)[0]).toMatchObject({
      eventId: 'e1',
      excluded: true,
      suggestedFix: 'went over'
    })
    expect(journalCount(events)).toEqual({ issues: 0, excluded: 1, reviews: 0 })
  })

  it('retracts an issue from the live projection and all counts', () => {
    const events = [issueEvent('e1'), retractionEvent('t1', 'e1')]

    expect(journalRows(events)).toEqual([])
    expect(journalCount(events)).toEqual({ issues: 0, excluded: 0, reviews: 0 })
    const stats = journalStats(events, 'all', now)
    expect(stats.rangeTotal).toBe(0)
    expect(stats.categories).toEqual([])
    expect(journalTopCategories(events, now)).toEqual({ categories: [] })
  })

  it('removes review-retracted issue and level events from every live read', () => {
    const events = [issueEvent('e1'), levelEvent('l1'), reviewRetractionEvent('r1', ['e1', 'l1'])]

    expect(journalRows(events)).toEqual([])
    expect(journalCount(events)).toEqual({ issues: 0, excluded: 0, reviews: 0 })
    const stats = journalStats(events, 'all', now)
    expect(stats.rangeTotal).toBe(0)
    expect(stats.reviews).toBe(0)
    expect(stats.categories).toEqual([])
    expect(journalTopCategories(events, now)).toEqual({ categories: [] })
    expect(levelImpressions(events, { framework: 'cefr', level: 'B1' }, null, now)).toMatchObject({
      impressions: [],
      remaining: 6,
      suggestion: null
    })
  })

  it('keeps a later valid event with a new id after a review retraction', () => {
    const events = [
      issueEvent('e1'),
      levelEvent('l1'),
      reviewRetractionEvent('r1', ['e1', 'l1']),
      issueEvent('e2', {
        filedAt: '2026-11-22T09:00:00.000Z',
        issue: { ...issueEvent('e2').issue, suggestedFix: 'went over' }
      }),
      levelEvent('l2', '2026-11-22T09:00:00.000Z')
    ]

    expect(journalRows(events).map((row) => row.eventId)).toEqual(['e2'])
    expect(journalCount(events)).toEqual({ issues: 1, excluded: 0, reviews: 1 })
  })

  it('ignores a review retraction aimed at another version', () => {
    const events = [
      issueEvent('e1'),
      reviewRetractionEvent('r1', ['e1'], { documentVersionId: 'v2' })
    ]

    expect(journalRows(events).map((row) => row.eventId)).toEqual(['e1'])
  })

  it('ignores a revision or retraction for another version', () => {
    const events = [
      issueEvent('e1'),
      { ...revisionEvent('r1', 'e1', { suggestedFix: 'wrong version' }), documentVersionId: 'v2' },
      { ...retractionEvent('t1', 'e1'), documentVersionId: 'v2' }
    ]

    expect(journalRows(events)[0]).toMatchObject({
      eventId: 'e1',
      suggestedFix: 'went'
    })
  })
})
