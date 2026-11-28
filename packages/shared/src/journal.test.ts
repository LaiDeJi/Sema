import { describe, expect, it } from 'vitest'
import {
  JournalEventSchema,
  buildExclusionJournalEvent,
  buildReviewRetractionJournalEvent,
  type JournalIssueEvent
} from './journal'
import { sentenceForSpan } from './journal'

const issue = {
  id: 'issue-1',
  quote: 'go',
  start: 15,
  end: 17,
  category: '时态',
  suggestedFix: 'went',
  explanationL1: '上周末的事用过去时。'
}

const filedAt = '2026-11-21T08:00:00.000Z'

const issueEvent = {
  v: 1,
  id: 'evt-1',
  kind: 'issue',
  profileId: 'p1',
  documentId: 'd1',
  documentVersionId: 'v1',
  documentTitle: 'A Late Latte',
  documentKind: 'free',
  filedAt,
  source: 'feedback',
  sentence: 'Last weekend I go to a coffee shop.',
  sentenceStart: 0,
  sentenceEnd: 35,
  targetStart: 15,
  targetEnd: 17,
  issue
}

describe('journal event union', () => {
  it('parses an issue event with its immutable sentence snapshot', () => {
    const parsed = JournalEventSchema.parse(issueEvent)
    expect(parsed.kind).toBe('issue')
    if (parsed.kind !== 'issue') throw new Error('expected issue')
    expect(parsed.issue.id).toBe('issue-1')
    expect(parsed.documentVersionId).toBe('v1')
    expect(parsed.targetStart).toBe(15)
    expect(parsed.sentence.slice(parsed.targetStart, parsed.targetEnd)).toBe('go')
  })

  it('parses a level event with the framework-qualified estimate', () => {
    const parsed = JournalEventSchema.parse({
      v: 1,
      id: 'evt-2',
      kind: 'level',
      profileId: 'p1',
      documentId: 'd1',
      documentVersionId: 'v1',
      filedAt,
      source: 'feedback',
      framework: 'cefr',
      level: 'B2'
    })
    expect(parsed).toMatchObject({ kind: 'level', framework: 'cefr', level: 'B2' })
  })

  it('requires a review retraction to name events and field paths', () => {
    const retraction = buildReviewRetractionJournalEvent({
      id: 'evt-retract',
      profileId: 'p1',
      documentId: 'd1',
      documentVersionId: 'v1',
      filedAt,
      targetEventIds: ['evt-1', 'evt-2'],
      invalidFields: ['summaryL1', 'issues.0.explanationL1']
    })
    expect(JournalEventSchema.parse(retraction)).toMatchObject({
      kind: 'review_retraction',
      targetEventIds: ['evt-1', 'evt-2'],
      invalidFields: ['summaryL1', 'issues.0.explanationL1']
    })
    expect(JournalEventSchema.safeParse({ ...retraction, targetEventIds: [] }).success).toBe(false)
    expect(JournalEventSchema.safeParse({ ...retraction, invalidFields: [] }).success).toBe(false)
  })

  it('rejects an issue event without its version, sentence, or issue id', () => {
    expect(
      JournalEventSchema.safeParse({ ...issueEvent, documentVersionId: undefined }).success
    ).toBe(false)
    expect(JournalEventSchema.safeParse({ ...issueEvent, sentence: undefined }).success).toBe(false)
    expect(
      JournalEventSchema.safeParse({
        ...issueEvent,
        issue: { ...issue, id: undefined }
      }).success
    ).toBe(false)
  })

  it('rejects the pre-union event shape that nested the issue without a kind', () => {
    const old: Record<string, unknown> = { ...issueEvent }
    delete old['kind']
    expect(JournalEventSchema.safeParse(old).success).toBe(false)
  })

  it('keeps the target span inside the sentence', () => {
    expect(issueEvent.targetStart).toBeGreaterThanOrEqual(issueEvent.sentenceStart)
    expect(issueEvent.targetEnd).toBeLessThanOrEqual(issueEvent.sentenceEnd)
  })

  it('carries the source document title and kind for a deleted document', () => {
    const parsed = JournalEventSchema.parse(issueEvent) as JournalIssueEvent
    expect(parsed.documentTitle).toBe('A Late Latte')
    expect(parsed.documentKind).toBe('free')
  })

  it('parses an exclusion event, and an undo without an outcome', () => {
    const excluded = {
      v: 1,
      id: 'evt-3',
      kind: 'exclusion',
      profileId: 'p1',
      documentId: 'd1',
      filedAt,
      source: 'feedback',
      targetEventId: 'evt-1',
      action: 'exclude',
      outcome: 'agreed',
      reasonL1: '这里用过去时也对。',
      at: filedAt
    }
    expect(JournalEventSchema.parse(excluded)).toMatchObject({
      kind: 'exclusion',
      targetEventId: 'evt-1',
      action: 'exclude',
      outcome: 'agreed'
    })

    // Undo carries no outcome; exclude must carry one.
    const undo = { ...excluded, action: 'undo', outcome: undefined }
    expect(JournalEventSchema.safeParse(undo).success).toBe(true)
    const noOutcome = { ...excluded, outcome: undefined }
    expect(JournalEventSchema.safeParse(noOutcome).success).toBe(false)
    const undoWithOutcome = { ...excluded, action: 'undo' }
    expect(JournalEventSchema.safeParse(undoWithOutcome).success).toBe(false)
  })
})

describe('buildExclusionJournalEvent', () => {
  const common = {
    id: 'x1',
    profileId: 'p1',
    documentId: 'd1',
    targetEventId: 'evt-1',
    filedAt,
    at: filedAt
  }

  it('builds an exclude event with its outcome and trimmed L1 reason', () => {
    const event = buildExclusionJournalEvent({
      ...common,
      action: 'exclude',
      outcome: 'disagreed',
      reasonL1: '  这里用过去式也对。  '
    })

    expect(event).toEqual({
      v: 1,
      id: 'x1',
      kind: 'exclusion',
      profileId: 'p1',
      documentId: 'd1',
      filedAt,
      source: 'feedback',
      targetEventId: 'evt-1',
      action: 'exclude',
      outcome: 'disagreed',
      reasonL1: '这里用过去式也对。',
      at: filedAt
    })
    expect(JournalEventSchema.parse(event).kind).toBe('exclusion')
  })

  it('omits an empty reason and keeps an unavailable decision honest', () => {
    const event = buildExclusionJournalEvent({
      ...common,
      action: 'exclude',
      outcome: 'unavailable',
      reasonL1: '   '
    })

    expect(event).not.toHaveProperty('reasonL1')
    expect(event).toMatchObject({ outcome: 'unavailable' })
  })

  it('builds an undo without an outcome, so it cannot claim a second opinion', () => {
    const event = buildExclusionJournalEvent({ ...common, id: 'x2', action: 'undo' })

    expect(event).toMatchObject({ action: 'undo', targetEventId: 'evt-1' })
    expect(event).not.toHaveProperty('outcome')
    expect(event).not.toHaveProperty('reasonL1')
    expect(JournalEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('sentenceForSpan', () => {
  const text = 'Last weekend I go to a coffee shop. Then I stayed home.'

  it('returns the sentence around a span and its document offsets', () => {
    expect(sentenceForSpan(text, 13, 15)).toEqual({
      sentence: 'Last weekend I go to a coffee shop.',
      sentenceStart: 0,
      sentenceEnd: 35
    })
  })

  it('finds a span in a later sentence', () => {
    expect(sentenceForSpan(text, 43, 49)).toEqual({
      sentence: 'Then I stayed home.',
      sentenceStart: 36,
      sentenceEnd: 55
    })
  })

  it('treats a newline as a sentence boundary', () => {
    expect(sentenceForSpan('First line\nsecond line', 13, 19)).toEqual({
      sentence: 'second line',
      sentenceStart: 11,
      sentenceEnd: 22
    })
  })

  it('handles CJK sentence punctuation', () => {
    const chinese = '我去了商店。他留在家里。'
    expect(sentenceForSpan(chinese, 7, 9)).toEqual({
      sentence: '他留在家里。',
      sentenceStart: 6,
      sentenceEnd: 12
    })
  })

  it('does not split on a known abbreviation', () => {
    const abbreviated = 'Mr. Smith went home. He slept.'
    expect(sentenceForSpan(abbreviated, 4, 9)).toEqual({
      sentence: 'Mr. Smith went home.',
      sentenceStart: 0,
      sentenceEnd: 20
    })
  })

  it('trims surrounding whitespace while keeping exact offsets', () => {
    const padded = '  Hello there.  '
    expect(sentenceForSpan(padded, 8, 13)).toEqual({
      sentence: 'Hello there.',
      sentenceStart: 2,
      sentenceEnd: 14
    })
  })

  it('falls back to the whole text when there is no boundary', () => {
    expect(sentenceForSpan('a single fragment', 2, 8)).toEqual({
      sentence: 'a single fragment',
      sentenceStart: 0,
      sentenceEnd: 17
    })
  })

  it('clamps a span at the end of the text to the last sentence', () => {
    expect(sentenceForSpan(text, 54, 55).sentence).toBe('Then I stayed home.')
  })
})
