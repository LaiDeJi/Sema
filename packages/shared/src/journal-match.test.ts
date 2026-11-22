import { describe, expect, it } from 'vitest'
import type { JournalEvent, JournalIssueEvent } from './journal'
import { journalIssueMatches, normalizeQuote, seenIssueCount } from './journal-match'

function issueEvent(id: string, category: string, quote: string): JournalIssueEvent {
  return {
    v: 1,
    id,
    kind: 'issue',
    profileId: 'p1',
    documentId: 'd1',
    documentVersionId: 'v1',
    documentTitle: 'A Late Latte',
    documentKind: 'free',
    filedAt: '2026-11-21T08:00:00.000Z',
    source: 'feedback',
    sentence: quote,
    sentenceStart: 0,
    sentenceEnd: quote.length,
    targetStart: 0,
    targetEnd: quote.length,
    issue: {
      id,
      quote,
      start: 0,
      end: quote.length,
      category,
      suggestedFix: 'fixed',
      explanationL1: '解释'
    }
  }
}

describe('quote normalization', () => {
  it('collapses whitespace, ignores case, and ignores punctuation', () => {
    expect(normalizeQuote('  I   GO to the café. ')).toBe('i go to the café')
    expect(normalizeQuote("Don't  stop—now!")).toBe(normalizeQuote('dont stop now'))
    expect(normalizeQuote('well-known')).toBe(normalizeQuote('WELL KNOWN'))
  })

  it('keeps CJK text while dropping its punctuation', () => {
    expect(normalizeQuote('我去了商店。')).toBe(normalizeQuote('我去了商店'))
  })
})

describe('seen-count matcher', () => {
  it('matches the same category and the same normalized quote', () => {
    expect(
      journalIssueMatches(
        { category: '时态', quote: 'I go to' },
        { category: '时态', quote: '  i   GO   TO. ' }
      )
    ).toBe(true)
    expect(
      journalIssueMatches(
        { category: '时态', quote: 'I go to' },
        { category: '介词', quote: 'I go to' }
      )
    ).toBe(false)
    expect(
      journalIssueMatches(
        { category: '时态', quote: 'I go to' },
        { category: '时态', quote: 'I went to' }
      )
    ).toBe(false)
  })

  it('counts every matching issue event, including the current one', () => {
    const events: JournalEvent[] = [
      issueEvent('e1', '时态', 'I go to'),
      issueEvent('e2', '时态', 'i  GO to!'),
      issueEvent('e3', '介词', 'I go to'),
      {
        v: 1,
        id: 'e4',
        kind: 'level',
        profileId: 'p1',
        documentId: 'd1',
        documentVersionId: 'v1',
        filedAt: '2026-11-21T08:00:00.000Z',
        source: 'feedback',
        framework: 'cefr',
        level: 'B1'
      }
    ]

    expect(seenIssueCount(events, { category: '时态', quote: 'I go to' })).toBe(2)
  })

  it('returns zero when the profile has no matching issue', () => {
    expect(
      seenIssueCount([issueEvent('e1', '时态', 'I go to')], {
        category: '时态',
        quote: 'I went to'
      })
    ).toBe(0)
  })
})
