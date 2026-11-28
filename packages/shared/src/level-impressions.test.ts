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

  it('moves exactly one step even when the estimates point farther', () => {
    const up = suggestLevel(six('C1'), { framework: 'cefr', level: 'B1' }, now)
    expect(up?.evidenceLevel).toBe('C1')
    expect(up?.suggestedLevel).toBe('B2')

    const down = suggestLevel(six('A1'), { framework: 'cefr', level: 'B2' }, now)
    expect(down?.evidenceLevel).toBe('A1')
    expect(down?.suggestedLevel).toBe('B1')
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

  it('never suggests the band the profile already selected', () => {
    const current = six('B1')
    current[0] = impression(daysAgo(0), 'C1', 'cefr', 'e0')
    expect(suggestLevel(current, { framework: 'cefr', level: 'B1' }, now)).toBeNull()
  })

  it('ignores a level code outside the framework catalog', () => {
    expect(suggestLevel(six('Z9'), { framework: 'cefr', level: 'B1' }, now)).toBeNull()
  })
})

function levelEvent(id: string, at: string, level: string, framework = 'cefr'): JournalEvent {
  return buildLevelJournalEvent({
    id,
    profileId: 'p1',
    documentId: 'd1',
    documentVersionId: 'v1',
    filedAt: at,
    framework: framework as 'cefr',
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
    expect(read.currentLevel).toEqual({ framework: 'cefr', level: 'B1' })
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

  it('shows 再积累 N 次 progress under six impressions', () => {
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

  it('suppresses the same suggestion while dismissed, and shows it again after five new reviews', () => {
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
    const currentLevel = { framework: 'cefr' as const, level: 'B1' }

    expect(
      levelImpressions(
        events,
        currentLevel,
        { at: daysAgo(10), framework: 'jlpt', level: 'B2' },
        now
      ).dismissed
    ).toBe(false)
    expect(
      levelImpressions(
        events,
        currentLevel,
        { at: daysAgo(10), framework: 'cefr', level: 'C1' },
        now
      ).dismissed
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
    const retraction = buildReviewRetractionJournalEvent({
      id: 'retract-new',
      profileId: 'p1',
      documentId: 'd1',
      documentVersionId: 'v1',
      filedAt: daysAgo(0),
      targetEventIds: fresh.map((event) => event.id),
      invalidFields: ['summaryL1']
    })
    const revealed = levelImpressions(
      [...before, ...fresh],
      { framework: 'cefr', level: 'B1' },
      dismissal,
      now
    )
    expect(revealed.dismissed).toBe(false)

    const retracted = levelImpressions(
      [...before, ...fresh, retraction],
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
