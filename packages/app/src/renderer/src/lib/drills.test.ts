import { describe, expect, it } from 'vitest'
import {
  drillLengthLine,
  drillPipStatuses,
  drillResultFromAttempt,
  drillScopeLabel,
  drillTakeaway,
  type DrillResultLike
} from './drills'

function results(entries: [string, DrillResultLike][]): Map<string, DrillResultLike> {
  return new Map(entries)
}

describe('drillPipStatuses', () => {
  it('marks recorded results, the current exercise, and the future in order', () => {
    const ids = ['e1', 'e2', 'e3', 'e4', 'e5']
    const pip = drillPipStatuses(
      ids,
      results([
        ['e1', { status: 'judged', verdict: 'solved' }],
        ['e2', { status: 'judged', verdict: 'partial' }],
        ['e3', { status: 'judged', verdict: 'offTarget' }],
        ['e4', { status: 'skipped', verdict: null }]
      ]),
      4
    )
    expect(pip).toEqual(['solved', 'partial', 'offTarget', 'skipped', 'current'])
  })

  it('keeps a recorded current exercise in its verdict colour', () => {
    const pip = drillPipStatuses(
      ['e1', 'e2'],
      results([['e1', { status: 'judged', verdict: 'solved' }]]),
      0
    )
    expect(pip).toEqual(['solved', 'future'])
  })
})

describe('round restoration', () => {
  const attempt = {
    sourceEventId: 'e1',
    category: '时态',
    sentence: 'I go yesterday.',
    targetStart: 2,
    targetEnd: 5,
    instructionL1: '只改加下划线的这一处。',
    filedAt: '2026-11-22T08:00:00.000Z',
    documentTitle: 'A trip',
    answer: 'I went yesterday.',
    status: 'judged' as const,
    verdict: 'solved' as const,
    noteL1: '改对了。',
    hintUsed: false,
    suggestedFix: 'went',
    explanationL1: '过去时。',
    answeredAt: '2026-11-22T08:01:00.000Z'
  }

  it('restores a judged attempt with its verdict and answer', () => {
    expect(drillResultFromAttempt(attempt)).toEqual({
      status: 'judged',
      verdict: 'solved',
      noteL1: '改对了。',
      answer: 'I went yesterday.',
      hintUsed: false
    })
  })

  it('restores a skipped attempt without a verdict', () => {
    expect(
      drillResultFromAttempt({ ...attempt, status: 'skipped', verdict: null, noteL1: null })
    ).toEqual({
      status: 'skipped',
      verdict: null,
      noteL1: null,
      answer: 'I went yesterday.',
      hintUsed: false
    })
  })
})

describe('history display', () => {
  it('uses the capped length form when the round used a shorter set', () => {
    expect(
      drillLengthLine({
        chosenLength: 12,
        actualLength: 7,
        endedEarly: false,
        counts: { recorded: 7 }
      })
    ).toEqual({
      key: 'drills.summaryLength',
      values: { chosen: 12, actual: 7 }
    })
  })

  it('uses the early-ended form with the recorded count', () => {
    expect(
      drillLengthLine({
        chosenLength: 12,
        actualLength: 7,
        endedEarly: true,
        counts: { recorded: 1 }
      })
    ).toEqual({
      key: 'drills.summaryLengthEarly',
      values: { chosen: 12, recorded: 1, actual: 7 }
    })
  })

  it('names the scope, including a picked category', () => {
    const translate = (key: string): string => key
    expect(drillScopeLabel({ mode: 'weak-first' }, translate)).toBe('drills.scopeWeak')
    expect(drillScopeLabel({ mode: 'all' }, translate)).toBe('drills.scopeAll')
    expect(drillScopeLabel({ mode: 'pick', category: '时态' }, translate)).toBe(
      'drills.scopePick · 时态'
    )
  })
})

describe('drillTakeaway', () => {
  const counts = (overrides: Partial<Parameters<typeof drillTakeaway>[0]> = {}) => ({
    solved: 0,
    partial: 0,
    offTarget: 0,
    skipped: 0,
    hinted: 0,
    recorded: 0,
    ...overrides
  })

  it('says nothing for an empty round', () => {
    expect(drillTakeaway(counts())).toEqual({ key: 'none', values: {} })
  })

  it('recognises a clean round', () => {
    expect(drillTakeaway(counts({ solved: 6, recorded: 6 }))).toEqual({
      key: 'allSolved',
      values: { count: 6 }
    })
  })

  it('names meaning drift when off-target dominates', () => {
    expect(drillTakeaway(counts({ offTarget: 3, partial: 1, solved: 1, recorded: 5 }))).toEqual({
      key: 'meaningDrift',
      values: { count: 3 }
    })
  })

  it('reports most solved when the majority held', () => {
    expect(drillTakeaway(counts({ solved: 4, partial: 1, skipped: 1, recorded: 6 }))).toEqual({
      key: 'mostlySolved',
      values: { solved: 4, recorded: 6 }
    })
  })

  it('reports a mostly unfinished round', () => {
    expect(drillTakeaway(counts({ solved: 1, partial: 3, recorded: 4 }))).toEqual({
      key: 'mostlyUnfinished',
      values: { solved: 1, recorded: 4 }
    })
  })

  it('recognises a fully skipped round', () => {
    expect(drillTakeaway(counts({ skipped: 3, recorded: 3 }))).toEqual({
      key: 'allSkipped',
      values: { count: 3 }
    })
  })
})
