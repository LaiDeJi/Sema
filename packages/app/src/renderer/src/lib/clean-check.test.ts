import { describe, expect, it } from 'vitest'
import { cleanCheckDue, type CleanCheckInput } from './clean-check'

const base: CleanCheckInput = {
  kind: 'feedback',
  status: 'settled-empty',
  issueCount: 0,
  reused: false,
  freshSettle: true,
  runProfileId: 'p1',
  foreground: { surface: 'writing', profileId: 'p1' }
}

describe('clean-check overlay trigger', () => {
  it('fires for a fresh zero-issue correctness settle in foreground Writing', () => {
    expect(cleanCheckDue(base)).toBe(true)
    expect(cleanCheckDue({ ...base, status: 'settled' })).toBe(true)
  })

  it('stays silent for a report that found issues', () => {
    expect(cleanCheckDue({ ...base, issueCount: 2 })).toBe(false)
    expect(cleanCheckDue({ ...base, issueCount: null })).toBe(false)
  })

  it('stays silent when a saved report was reused without a model call', () => {
    expect(cleanCheckDue({ ...base, reused: true })).toBe(false)
  })

  it('stays silent for a rehydrated or reopened result', () => {
    expect(cleanCheckDue({ ...base, freshSettle: false })).toBe(false)
  })

  it('stays silent for an improvement or a failed run', () => {
    expect(cleanCheckDue({ ...base, kind: 'improvement' })).toBe(false)
    expect(cleanCheckDue({ ...base, status: 'failed', issueCount: null })).toBe(false)
    expect(cleanCheckDue({ ...base, status: 'cancelled', issueCount: null })).toBe(false)
  })

  it('stays silent when the settle belongs to another profile or surface', () => {
    expect(cleanCheckDue({ ...base, foreground: { surface: 'journal', profileId: 'p1' } })).toBe(
      false
    )
    expect(cleanCheckDue({ ...base, foreground: { surface: 'writing', profileId: 'p2' } })).toBe(
      false
    )
    expect(cleanCheckDue({ ...base, foreground: { surface: 'topics', profileId: 'p1' } })).toBe(
      false
    )
  })
})
