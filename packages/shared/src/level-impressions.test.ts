import { describe, expect, it } from 'vitest'
import {
  LEVEL_IMPRESSION_EVIDENCE_SIZE,
  LEVEL_IMPRESSION_MIN_SPAN_DAYS,
  LEVEL_IMPRESSION_WINDOW_DAYS,
  LevelImpressionsReadSchema,
  levelImpressions,
  suggestLevel,
  type LevelImpression
} from './level-impressions'
import {
  buildLevelJournalEvent,
  buildReviewRetractionJournalEvent,
  type JournalEvent
} from './journal'
import type { FrameworkId } from './levels'

const DAY = 24 * 60 * 60 * 1000
const now = new Date('2026-11-21T12:00:00.000Z')

function daysAgo(days: number, hour = 12): string {
  return new Date(now.getTime() - days * DAY + (hour - 12) * 60 * 60 * 1000).toISOString()
}

function impression(
  at: string,
  level: string,
  framework: LevelImpression['framework'] = 'cefr',
  eventId = `${at}-${level}`
): LevelImpression {
  return { eventId, at, framework, level }
}

/** Six impressions spread evenly across `spanDays`, all at `level`. */
function six(
  level: string,
  spanDays = 21,
  framework: LevelImpression['framework'] = 'cefr'
): LevelImpression[] {
  return Array.from({ length: 6 }, (_, index) =>
    impression(daysAgo(Math.round((spanDays * (5 - index)) / 5)), level, framework, `e${index}`)
  )
}

describe('level impression thresholds', () => {
  it('keeps the settled 90-day / six-impression / 5-of-6 / 14-day shape', () => {
    expect(LEVEL_IMPRESSION_WINDOW_DAYS).toBe(90)
    expect(LEVEL_IMPRESSION_EVIDENCE_SIZE).toBe(6)
    expect(LEVEL_IMPRESSION_MIN_SPAN_DAYS).toBe(14)
  })

  it('suggests one band up when all six recent impressions point there', () => {
    const suggestion = suggestLevel(six('B2'), { framework: 'cefr', level: 'B1' }, now)

    expect(suggestion).toEqual({
      framework: 'cefr',
      evidenceLevel: 'B2',
      suggestedLevel: 'B2',
      count: 6,
      spanDays: 21
    })
  })

  it('needs five of the last six, not a simple majority', () => {
    const five = six('B2')
    five[0] = impression(daysAgo(0), 'B1', 'cefr', 'e0')
    expect(suggestLevel(five, { framework: 'cefr', level: 'B1' }, now)?.count).toBe(5)

    const four = six('B2')
    four[0] = impression(daysAgo(0), 'B1', 'cefr', 'e0')
    four[1] = impression(daysAgo(3), 'B1', 'cefr', 'e1')
    expect(suggestLevel(four, { framework: 'cefr', level: 'B1' }, now)).toBeNull()
  })

  it('needs six impressions, not five', () => {
    const five = six('B2').slice(0, 5)
    expect(suggestLevel(five, { framework: 'cefr', level: 'B1' }, now)).toBeNull()
  })

  it('needs a 14-day span; 13 days is not enough', () => {
    expect(suggestLevel(six('B2', 13), { framework: 'cefr', level: 'B1' }, now)).toBeNull()
    expect(suggestLevel(six('B2', 14), { framework: 'cefr', level: 'B1' }, now)?.spanDays).toBe(14)
  })

  it('looks at the last six within 90 days only', () => {
    // The oldest event falls outside the window and cannot make up six.
    const stale = six('B2')
    stale[0] = impression(daysAgo(91), 'B2', 'cefr', 'stale')
    expect(suggestLevel(stale, { framework: 'cefr', level: 'B1' }, now)).toBeNull()

    // A seventh, recent event pushes an older contrary one out of the six.
    const seven = [impression(daysAgo(22), 'B1', 'cefr', 'old'), ...six('B2', 20)]
    expect(suggestLevel(seven, { framework: 'cefr', level: 'B1' }, now)?.count).toBe(6)
  })

  it('excludes another framework after a target change', () => {
    expect(suggestLevel(six('N2', 21, 'jlpt'), { framework: 'cefr', level: 'B1' }, now)).toBeNull()

    // A target change resets the evidence: five current-framework impressions
    // plus one from the old framework do not make six.
    const mixed = six('B2')
    mixed[2] = impression(daysAgo(8), 'N2', 'jlpt', 'jlpt-1')
    expect(suggestLevel(mixed, { framework: 'cefr', level: 'B1' }, now)).toBeNull()
  })

  it('moves exactly one step up even when the estimates point farther', () => {
    const up = suggestLevel(six('C1'), { framework: 'cefr', level: 'B1' }, now)
    expect(up?.evidenceLevel).toBe('C1')
    expect(up?.suggestedLevel).toBe('B2')
  })

  it('never suggests lowering the goal level when estimates point below it', () => {
    expect(suggestLevel(six('A1'), { framework: 'cefr', level: 'B2' }, now)).toBeNull()
    expect(suggestLevel(six('B1'), { framework: 'cefr', level: 'B2' }, now)).toBeNull()

    // Five below the goal still do not fire, even with one above it mixed in.
    const mixed = six('A2')
    mixed[0] = impression(daysAgo(0), 'C1', 'cefr', 'e0')
    expect(suggestLevel(mixed, { framework: 'cefr', level: 'B2' }, now)).toBeNull()
  })

  it('uses the framework catalog order, including HSK 7-9 and JLPT', () => {
    expect(suggestLevel(six('N2', 21, 'jlpt'), { framework: 'jlpt', level: 'N3' }, now)).toEqual({
      framework: 'jlpt',
      evidenceLevel: 'N2',
      suggestedLevel: 'N2',
      count: 6,
      spanDays: 21
    })
    expect(
      suggestLevel(six('7-9', 21, 'hsk'), { framework: 'hsk', level: '6' }, now)?.suggestedLevel
    ).toBe('7-9')
  })

  it('never suggests the goal level itself', () => {
    const goal = six('B1')
    goal[0] = impression(daysAgo(0), 'C1', 'cefr', 'e0')
    expect(suggestLevel(goal, { framework: 'cefr', level: 'B1' }, now)).toBeNull()
  })

  it('ignores a level code outside the framework catalog', () => {
    expect(suggestLevel(six('Z9'), { framework: 'cefr', level: 'B1' }, now)).toBeNull()
  })
})

/** Each id defaults to its own essay; pass documentId + version to model a re-review. */
function levelEvent(
  id: string,
  at: string,
  level: string,
  framework: FrameworkId = 'cefr',
  documentId = `doc-${id}`,
  documentVersionId = 'v1'
): JournalEvent {
  return buildLevelJournalEvent({
    id,
    profileId: 'p1',
    documentId,
    documentVersionId,
    filedAt: at,
    framework,
    level
  })
}

function issueEvent(id: string, at: string): JournalEvent {
  return {
    v: 1,
    id,
    kind: 'issue',
    profileId: 'p1',
    documentId: 'd1',
    documentVersionId: 'v1',
    documentTitle: 'A Late Latte',
    documentKind: 'free',
    filedAt: at,
    source: 'feedback',
    sentence: 'Yesterday I go to a shop.',
    sentenceStart: 0,
    sentenceEnd: 23,
    targetStart: 12,
    targetEnd: 14,
    issue: {
      id: 'i1',
      quote: 'go',
      start: 12,
      end: 14,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
  }
}

describe('journal level impressions read', () => {
  it('reads the last six within 90 days, newest first, and reports progress', () => {
    const events = [
      issueEvent('issue-1', daysAgo(1)),
      ...Array.from({ length: 7 }, (_, index) =>
        levelEvent(`e${index}`, daysAgo(index * 4), index === 6 ? 'C1' : 'B2')
      )
    ]

    const read = levelImpressions(events, { framework: 'cefr', level: 'B1' }, null, now)

    expect(read.framework).toBe('cefr')
    expect(read.goalLevel).toEqual({ framework: 'cefr', level: 'B1' })
    expect(read.impressions).toHaveLength(6)
    expect(read.impressions.map((entry) => entry.eventId)).toEqual([
      'e0',
      'e1',
      'e2',
      'e3',
      'e4',
      'e5'
    ])
    expect(read.remaining).toBe(0)
    expect(read.suggestion?.count).toBe(6)
    expect(read.dismissal).toBeNull()
    expect(read.dismissed).toBe(false)
    // The read is a projection: no journal event is rewritten or reordered.
    expect(events).toHaveLength(8)
    expect(events[1]?.kind).toBe('level')
    expect(LevelImpressionsReadSchema.safeParse(read).success).toBe(true)
  })

  it('keeps below-goal estimates as evidence with no suggestion', () => {
    const events = Array.from({ length: 6 }, (_, index) =>
      levelEvent(`e${index}`, daysAgo(index * 4), 'A2')
    )

    const read = levelImpressions(events, { framework: 'cefr', level: 'B2' }, null, now)

    expect(read.impressions).toHaveLength(6)
    expect(read.impressions.every((entry) => entry.level === 'A2')).toBe(true)
    expect(read.suggestion).toBeNull()
    expect(read.remaining).toBe(0)
    expect(read.dismissed).toBe(false)
  })

  it('shows 再积累 N 篇 progress under six impressions', () => {
    const events = Array.from({ length: 4 }, (_, index) =>
      levelEvent(`e${index}`, daysAgo(index * 5), 'N2', 'jlpt')
    )
    const read = levelImpressions(events, { framework: 'jlpt', level: 'N3' }, null, now)

    expect(read.impressions).toHaveLength(4)
    expect(read.remaining).toBe(2)
    expect(read.suggestion).toBeNull()
  })

  it('excludes another framework from the band and the suggestion', () => {
    const events = [
      ...Array.from({ length: 6 }, (_, index) =>
        levelEvent(`cefr-${index}`, daysAgo(index * 3), 'B2')
      ),
      ...Array.from({ length: 6 }, (_, index) =>
        levelEvent(`jlpt-${index}`, daysAgo(index * 3), 'N2', 'jlpt')
      )
    ]

    const read = levelImpressions(events, { framework: 'cefr', level: 'B1' }, null, now)

    expect(read.impressions.every((entry) => entry.framework === 'cefr')).toBe(true)
    expect(read.impressions).toHaveLength(6)
    expect(read.suggestion?.suggestedLevel).toBe('B2')
  })

  it('suppresses the same suggestion while dismissed, and shows it again after five new essays', () => {
    const dismissal = { at: daysAgo(20), framework: 'cefr' as const, level: 'B2' }
    // Six impressions, all before the dismissal and spanning 20 days.
    const before = Array.from({ length: 6 }, (_, index) =>
      levelEvent(`old-${index}`, daysAgo(45 - index * 4), 'B2')
    )

    const suppressed = levelImpressions(before, { framework: 'cefr', level: 'B1' }, dismissal, now)
    expect(suppressed.suggestion).toBeNull()
    expect(suppressed.dismissed).toBe(true)

    const fresh = Array.from({ length: 5 }, (_, index) =>
      levelEvent(`new-${index}`, daysAgo(index + 1), 'B2')
    )
    const revealed = levelImpressions(
      [...before, ...fresh],
      { framework: 'cefr', level: 'B1' },
      dismissal,
      now
    )
    expect(revealed.dismissed).toBe(false)
    expect(revealed.suggestion?.suggestedLevel).toBe('B2')
  })

  it('does not let a dismissal for another framework or band hide this one', () => {
    const events = Array.from({ length: 6 }, (_, index) =>
      levelEvent(`e${index}`, daysAgo(index * 3), 'B2')
    )
    const goalLevel = { framework: 'cefr' as const, level: 'B1' }

    expect(
      levelImpressions(events, goalLevel, { at: daysAgo(10), framework: 'jlpt', level: 'B2' }, now)
        .dismissed
    ).toBe(false)
    expect(
      levelImpressions(events, goalLevel, { at: daysAgo(10), framework: 'cefr', level: 'C1' }, now)
        .dismissed
    ).toBe(false)
  })

  it('does not count review-retracted level events toward a dismissal', () => {
    const dismissal = { at: daysAgo(20), framework: 'cefr' as const, level: 'B2' }
    const before = Array.from({ length: 6 }, (_, index) =>
      levelEvent(`old-${index}`, daysAgo(45 - index * 4), 'B2')
    )
    const fresh = Array.from({ length: 5 }, (_, index) =>
      levelEvent(`new-${index}`, daysAgo(index + 1), 'B2')
    )
    const retractions = fresh.map((event, index) =>
      buildReviewRetractionJournalEvent({
        id: `retract-new-${index}`,
        profileId: 'p1',
        documentId: `doc-new-${index}`,
        documentVersionId: 'v1',
        filedAt: daysAgo(0),
        targetEventIds: [event.id],
        invalidFields: ['summaryL1']
      })
    )
    const revealed = levelImpressions(
      [...before, ...fresh],
      { framework: 'cefr', level: 'B1' },
      dismissal,
      now
    )
    expect(revealed.dismissed).toBe(false)

    const retracted = levelImpressions(
      [...before, ...fresh, ...retractions],
      { framework: 'cefr', level: 'B1' },
      dismissal,
      now
    )
    expect(retracted.dismissed).toBe(true)
    expect(retracted.suggestion).toBeNull()
    expect(retracted.impressions.map((entry) => entry.eventId)).toEqual([
      'old-5',
      'old-4',
      'old-3',
      'old-2',
      'old-1',
      'old-0'
    ])
  })

  it('counts one essay once, keeping its earliest analysis across re-reviews', () => {
    const events = [
      levelEvent('essay-first', daysAgo(20), 'B1', 'cefr', 'essay'),
      levelEvent('essay-again', daysAgo(2), 'B2', 'cefr', 'essay', 'v2'),
      ...Array.from({ length: 5 }, (_, index) =>
        levelEvent(`peer-${index}`, daysAgo(18 - index * 3), 'B2')
      )
    ]

    const read = levelImpressions(events, { framework: 'cefr', level: 'B1' }, null, now)
    const ids = read.impressions.map((entry) => entry.eventId)

    expect(ids).toContain('essay-first')
    expect(ids).not.toContain('essay-again')
    expect(read.impressions).toHaveLength(6)
    // Counting the re-review would make it six of six; first analyses only is five.
    expect(read.suggestion?.count).toBe(5)
    expect(read.suggestion?.evidenceLevel).toBe('B2')
  })

  it('keeps a document first analysis even when a target change moves it to another framework', () => {
    const events = [
      levelEvent('essay-jlpt', daysAgo(20), 'N2', 'jlpt', 'essay'),
      levelEvent('essay-cefr', daysAgo(2), 'B2', 'cefr', 'essay', 'v2'),
      ...Array.from({ length: 5 }, (_, index) =>
        levelEvent(`peer-${index}`, daysAgo(18 - index * 3), 'B2')
      )
    ]

    const read = levelImpressions(events, { framework: 'cefr', level: 'B1' }, null, now)
    const ids = read.impressions.map((entry) => entry.eventId)

    expect(ids).not.toContain('essay-cefr')
    expect(read.impressions).toHaveLength(5)
    expect(read.suggestion).toBeNull()
  })

  it('hands first place to the next valid analysis after a retracted first review', () => {
    const retraction = buildReviewRetractionJournalEvent({
      id: 'retract-essay',
      profileId: 'p1',
      documentId: 'essay',
      documentVersionId: 'v1',
      filedAt: daysAgo(24),
      targetEventIds: ['essay-bad'],
      invalidFields: ['summaryL1']
    })
    const events = [
      levelEvent('essay-bad', daysAgo(25), 'A2', 'cefr', 'essay'),
      retraction,
      levelEvent('essay-good', daysAgo(20), 'B2', 'cefr', 'essay', 'v2'),
      levelEvent('essay-later', daysAgo(2), 'C1', 'cefr', 'essay', 'v3'),
      ...Array.from({ length: 5 }, (_, index) =>
        levelEvent(`peer-${index}`, daysAgo(18 - index * 3), 'B2')
      )
    ]

    const read = levelImpressions(events, { framework: 'cefr', level: 'B1' }, null, now)
    const ids = read.impressions.map((entry) => entry.eventId)

    expect(ids).toContain('essay-good')
    expect(ids).not.toContain('essay-bad')
    expect(ids).not.toContain('essay-later')
    expect(read.impressions).toHaveLength(6)
    expect(read.suggestion?.count).toBe(6)
  })

  it('counts five further essays, not five re-reviews of one, after 先不改', () => {
    const dismissal = { at: daysAgo(20), framework: 'cefr' as const, level: 'B2' }
    // Six old essays across 20 days, all before the dismissal.
    const before = Array.from({ length: 6 }, (_, index) =>
      levelEvent(`old-${index}`, daysAgo(45 - index * 4), 'B2')
    )
    // One essay re-reviewed five times after the dismissal.
    const retried = Array.from({ length: 5 }, (_, index) =>
      levelEvent(`retry-${index}`, daysAgo(15 - index * 3), 'B2', 'cefr', 'retry', `v${index + 2}`)
    )

    const suppressed = levelImpressions(
      [...before, ...retried],
      { framework: 'cefr', level: 'B1' },
      dismissal,
      now
    )
    expect(suppressed.impressions).toHaveLength(6)
    expect(suppressed.dismissed).toBe(true)
    expect(suppressed.suggestion).toBeNull()

    // Four more essays reach the five further essays the reset waits for.
    const further = Array.from({ length: 4 }, (_, index) =>
      levelEvent(`fresh-${index}`, daysAgo(14 - index * 3), 'B2')
    )
    const revealed = levelImpressions(
      [...before, ...retried, ...further],
      { framework: 'cefr', level: 'B1' },
      dismissal,
      now
    )
    expect(revealed.dismissed).toBe(false)
    expect(revealed.suggestion?.suggestedLevel).toBe('B2')
  })

  it('keeps each essay first analysis when several documents were re-reviewed', () => {
    const events = [
      levelEvent('a-first', daysAgo(21), 'B2', 'cefr', 'doc-a'),
      levelEvent('a-later', daysAgo(3), 'A1', 'cefr', 'doc-a', 'v2'),
      levelEvent('b-first', daysAgo(19), 'B2', 'cefr', 'doc-b'),
      levelEvent('b-later', daysAgo(2), 'C1', 'cefr', 'doc-b', 'v2'),
      ...Array.from({ length: 4 }, (_, index) =>
        levelEvent(`peer-${index}`, daysAgo(16 - index * 3), 'B2')
      )
    ]

    const read = levelImpressions(events, { framework: 'cefr', level: 'B1' }, null, now)
    const ids = read.impressions.map((entry) => entry.eventId)

    expect(read.impressions).toHaveLength(6)
    expect(ids).toContain('a-first')
    expect(ids).toContain('b-first')
    expect(ids).not.toContain('a-later')
    expect(ids).not.toContain('b-later')
    // Later contrary estimates would have broken the six-way agreement.
    expect(read.suggestion?.count).toBe(6)
  })

  it('breaks a same-timestamp tie by event id so the first analysis is deterministic', () => {
    const events = [
      levelEvent('b', daysAgo(10), 'C1', 'cefr', 'doc-tie'),
      levelEvent('a', daysAgo(10), 'B2', 'cefr', 'doc-tie'),
      ...Array.from({ length: 5 }, (_, index) =>
        levelEvent(`peer-${index}`, daysAgo(20 - index * 3), 'B2')
      )
    ]

    const ids = levelImpressions(
      events,
      { framework: 'cefr', level: 'B1' },
      null,
      now
    ).impressions.map((entry) => entry.eventId)
    expect(ids).toContain('a')
    expect(ids).not.toContain('b')
  })

  it('ignores issue and exclusion events for the evidence', () => {
    const events = [
      ...Array.from({ length: 4 }, (_, index) => levelEvent(`e${index}`, daysAgo(index * 3), 'B2')),
      issueEvent('issue-1', daysAgo(1))
    ]
    expect(
      levelImpressions(events, { framework: 'cefr', level: 'B1' }, null, now).impressions
    ).toHaveLength(4)
  })
})
