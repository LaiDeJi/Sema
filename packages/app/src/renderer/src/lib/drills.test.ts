import { describe, expect, it } from 'vitest'
import { drillPipStatuses, drillTakeaway, type DrillResultLike } from './drills'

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
