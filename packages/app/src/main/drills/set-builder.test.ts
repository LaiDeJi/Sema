import { describe, expect, it } from 'vitest'
import type { JournalEvent, JournalIssueEvent } from '@sema/shared'
import { buildDrillSet, drillCategoryCounts, normalizeSentenceKey } from './set-builder'

const sentence = 'Yesterday I go to a coffee shop.'
const secondSentence = 'The barista ask me a question.'

function issue(overrides: Partial<JournalIssueEvent> & { id: string }): JournalIssueEvent {
  const base: JournalIssueEvent = {
    v: 1,
    id: overrides.id,
    kind: 'issue',
    profileId: 'p1',
    documentId: 'doc1',
    documentVersionId: 'v1',
    documentTitle: 'A Late Latte',
    documentKind: 'free',
    filedAt: '2026-11-10T04:00:00.000Z',
    source: 'feedback',
    sentence,
    sentenceStart: 0,
    sentenceEnd: sentence.length,
    targetStart: 12,
    targetEnd: 14,
    issue: {
      id: `issue-${overrides.id}`,
      quote: 'go',
      start: 12,
      end: 14,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
  }
  return { ...base, ...overrides, issue: { ...base.issue, ...overrides.issue } }
}

function exclusion(targetEventId: string, at = '2026-11-12T04:00:00.000Z'): JournalEvent {
  return {
    v: 1,
    id: `x-${targetEventId}`,
    kind: 'exclusion',
    profileId: 'p1',
    documentId: 'doc1',
    filedAt: at,
    source: 'feedback',
    targetEventId,
    action: 'exclude',
    outcome: 'agreed',
    at
  }
}

const now = new Date('2026-11-20T12:00:00.000Z')

describe('buildDrillSet', () => {
  it('never builds an exercise from an excluded event', () => {
    const events = [issue({ id: 'e1' }), exclusion('e1')]
    const set = buildDrillSet({
      events,
      scope: { mode: 'all' },
      length: 6,
      now,
      attemptedSentences: new Set()
    })
    expect(set.candidates).toEqual([])
    expect(set.eligible).toBe(0)
    expect(set.excluded).toBe(1)
    expect(set.journalTotal).toBe(0)
  })

  it('keeps one exercise per sentence, however many events it produced', () => {
    const events = [
      issue({ id: 'e1' }),
      issue({
        id: 'e2',
        issue: {
          id: 'issue-e2',
          quote: 'coffee',
          start: 19,
          end: 25,
          category: '用词',
          suggestedFix: 'café',
          explanationL1: '咖啡店。'
        }
      })
    ]
    const set = buildDrillSet({
      events,
      scope: { mode: 'all' },
      length: 6,
      now,
      attemptedSentences: new Set()
    })
    expect(set.candidates).toHaveLength(1)
    expect(normalizeSentenceKey(sentence)).toBe('yesterday i go to a coffee shop.')
  })

  it('keeps one exercise per category + quote across different sentences', () => {
    const other = 'Last week I go to the market.'
    const events = [
      issue({ id: 'e1' }),
      issue({
        id: 'e2',
        sentence: other,
        sentenceEnd: other.length,
        targetStart: 12,
        targetEnd: 14,
        filedAt: '2026-11-11T04:00:00.000Z'
      })
    ]
    const set = buildDrillSet({
      events,
      scope: { mode: 'all' },
      length: 6,
      now,
      attemptedSentences: new Set()
    })
    expect(set.candidates).toHaveLength(1)
    expect(set.candidates[0]?.seenCount).toBe(2)
  })

  it('prefers a sentence without an earlier attempt, then recency', () => {
    const other = 'The barista ask me a question.'
    const events = [
      issue({ id: 'e1', filedAt: '2026-11-18T04:00:00.000Z' }),
      issue({
        id: 'e2',
        sentence: other,
        sentenceEnd: other.length,
        targetStart: 13,
        targetEnd: 16,
        filedAt: '2026-11-10T04:00:00.000Z',
        issue: {
          id: 'issue-e2',
          quote: 'ask',
          start: 13,
          end: 16,
          category: '时态',
          suggestedFix: 'asked',
          explanationL1: '用过去时。'
        }
      })
    ]
    const set = buildDrillSet({
      events,
      scope: { mode: 'all' },
      length: 3,
      now,
      attemptedSentences: new Set([normalizeSentenceKey(sentence)])
    })
    expect(set.candidates[0]?.sourceEventId).toBe('e2')
  })

  it('sorts 常错优先 by the 8-week top three, then fills from the rest', () => {
    const events = [
      issue({
        id: 'a1',
        filedAt: '2026-11-18T04:00:00.000Z',
        sentence: 'A one.',
        sentenceEnd: 6,
        targetStart: 2,
        targetEnd: 5,
        issue: {
          id: 'ia1',
          quote: 'one',
          start: 2,
          end: 5,
          category: '时态',
          suggestedFix: '1',
          explanationL1: 'a'
        }
      }),
      issue({
        id: 'a2',
        filedAt: '2026-11-17T04:00:00.000Z',
        sentence: 'A two.',
        sentenceEnd: 6,
        targetStart: 2,
        targetEnd: 5,
        issue: {
          id: 'ia2',
          quote: 'two',
          start: 2,
          end: 5,
          category: '时态',
          suggestedFix: '2',
          explanationL1: 'a'
        }
      }),
      issue({
        id: 'b1',
        filedAt: '2026-11-16T04:00:00.000Z',
        sentence: 'B one.',
        sentenceEnd: 6,
        targetStart: 2,
        targetEnd: 5,
        issue: {
          id: 'ib1',
          quote: 'one',
          start: 2,
          end: 5,
          category: '用词',
          suggestedFix: '1',
          explanationL1: 'b'
        }
      }),
      issue({
        id: 'c1',
        filedAt: '2026-11-15T04:00:00.000Z',
        sentence: 'C one.',
        sentenceEnd: 6,
        targetStart: 2,
        targetEnd: 5,
        issue: {
          id: 'ic1',
          quote: 'one',
          start: 2,
          end: 5,
          category: '冠词',
          suggestedFix: '1',
          explanationL1: 'c'
        }
      }),
      issue({
        id: 'd1',
        filedAt: '2026-11-14T04:00:00.000Z',
        sentence: 'D one.',
        sentenceEnd: 6,
        targetStart: 2,
        targetEnd: 5,
        issue: {
          id: 'id1',
          quote: 'one',
          start: 2,
          end: 5,
          category: '介词',
          suggestedFix: '1',
          explanationL1: 'd'
        }
      }),
      issue({
        id: 'x1',
        filedAt: '2026-11-13T04:00:00.000Z',
        sentence: 'E one.',
        sentenceEnd: 6,
        targetStart: 2,
        targetEnd: 5,
        issue: {
          id: 'ix1',
          quote: 'one',
          start: 2,
          end: 5,
          category: '语序',
          suggestedFix: '1',
          explanationL1: 'e'
        }
      }),
      issue({
        id: 'old',
        filedAt: '2026-07-01T04:00:00.000Z',
        sentence: 'F one.',
        sentenceEnd: 6,
        targetStart: 2,
        targetEnd: 5,
        issue: {
          id: 'iold',
          quote: 'one',
          start: 2,
          end: 5,
          category: '拼写',
          suggestedFix: '1',
          explanationL1: 'f'
        }
      })
    ]
    const set = buildDrillSet({
      events,
      scope: { mode: 'weak-first' },
      length: 12,
      now,
      attemptedSentences: new Set()
    })
    expect(set.candidates.map((entry) => entry.category)).toEqual([
      '时态',
      '时态',
      '用词',
      '冠词',
      '介词',
      '语序',
      '拼写'
    ])
  })

  it('sorts 全部错题 strictly by recency once attempts are equal', () => {
    const events = [
      issue({ id: 'older', filedAt: '2026-11-10T04:00:00.000Z' }),
      issue({
        id: 'newer',
        filedAt: '2026-11-18T04:00:00.000Z',
        sentence: secondSentence,
        sentenceEnd: secondSentence.length,
        targetStart: 13,
        targetEnd: 16,
        issue: {
          id: 'issue-newer',
          quote: 'ask',
          start: 13,
          end: 16,
          category: '时态',
          suggestedFix: 'asked',
          explanationL1: '过去时。'
        }
      })
    ]
    const set = buildDrillSet({
      events,
      scope: { mode: 'all' },
      length: 6,
      now,
      attemptedSentences: new Set()
    })
    expect(set.candidates.map((entry) => entry.sourceEventId)).toEqual(['newer', 'older'])
  })

  it('keeps 自己挑 a strict category filter, and caps fewer distinct sentences', () => {
    const events = [
      issue({ id: 'e1' }),
      issue({
        id: 'e2',
        sentence: secondSentence,
        sentenceEnd: secondSentence.length,
        targetStart: 13,
        targetEnd: 16,
        issue: {
          id: 'issue-e2',
          quote: 'ask',
          start: 13,
          end: 16,
          category: '用词',
          suggestedFix: 'asked',
          explanationL1: '问。'
        }
      })
    ]
    const set = buildDrillSet({
      events,
      scope: { mode: 'pick', category: '时态' },
      length: 6,
      now,
      attemptedSentences: new Set()
    })
    expect(set.candidates.map((entry) => entry.sourceEventId)).toEqual(['e1'])
    expect(set.eligible).toBe(1)
    expect(set.roundLength).toBe(1)
    expect(set.excluded).toBe(0)
    expect(set.journalTotal).toBe(2)
    expect(set.categories).toEqual([
      { category: '时态', count: 1 },
      { category: '用词', count: 1 }
    ])
  })

  it('counts excluded events inside the scope', () => {
    const events = [issue({ id: 'e1' }), exclusion('e1')]
    const set = buildDrillSet({
      events,
      scope: { mode: 'pick', category: '时态' },
      length: 3,
      now,
      attemptedSentences: new Set()
    })
    expect(set.excluded).toBe(1)
    expect(set.journalTotal).toBe(0)
  })
})

describe('drillCategoryCounts', () => {
  it('counts exact trimmed categories and drops excluded events', () => {
    const events = [
      issue({ id: 'e1' }),
      issue({
        id: 'e2',
        filedAt: '2026-11-11T04:00:00.000Z',
        sentence: secondSentence,
        sentenceEnd: secondSentence.length,
        targetStart: 13,
        targetEnd: 16,
        issue: {
          id: 'issue-e2',
          quote: 'ask',
          start: 13,
          end: 16,
          category: ' 时态 ',
          suggestedFix: 'asked',
          explanationL1: '整段在讲昨天。'
        }
      }),
      exclusion('e2')
    ]
    expect(drillCategoryCounts(events)).toEqual([{ category: '时态', count: 1 }])
  })
})
