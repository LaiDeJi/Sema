import { describe, expect, it } from 'vitest'
import {
  SecondOpinionOutputSchema,
  SecondOpinionStateSchema,
  secondOpinionVerdict
} from './second-opinion'

const base = {
  runId: 'run-1',
  profileId: 'p1',
  eventId: 'e1',
  elapsedMs: 120,
  slow: false,
  outcome: null,
  reasonL1: null,
  failure: null
}

describe('second opinion state', () => {
  it('is status-only while running and carries no outcome', () => {
    const parsed = SecondOpinionStateSchema.parse({ ...base, status: 'running' })
    expect(parsed).toMatchObject({ status: 'running', outcome: null, reasonL1: null })
  })

  it('settles as exactly one of the three exclusion outcomes', () => {
    for (const outcome of ['agreed', 'disagreed', 'unavailable'] as const) {
      expect(
        SecondOpinionStateSchema.parse({
          ...base,
          status: 'settled',
          outcome,
          reasonL1: outcome === 'disagreed' ? '这里用过去时也对。' : null
        }).outcome
      ).toBe(outcome)
    }
  })

  it('requires an outcome when settled and forbids one before or after cancel', () => {
    expect(SecondOpinionStateSchema.safeParse({ ...base, status: 'settled' }).success).toBe(false)
    expect(
      SecondOpinionStateSchema.safeParse({ ...base, status: 'running', outcome: 'agreed' }).success
    ).toBe(false)
    expect(
      SecondOpinionStateSchema.safeParse({ ...base, status: 'cancelled', outcome: 'agreed' })
        .success
    ).toBe(false)
    expect(SecondOpinionStateSchema.safeParse({ ...base, status: 'cancelled' }).success).toBe(true)
  })

  it('keeps the reason only for a disagreement', () => {
    expect(
      SecondOpinionStateSchema.safeParse({
        ...base,
        status: 'settled',
        outcome: 'agreed',
        reasonL1: '这里用过去时也对。'
      }).success
    ).toBe(false)
    expect(
      SecondOpinionStateSchema.safeParse({
        ...base,
        status: 'settled',
        outcome: 'unavailable',
        reasonL1: '连不上。'
      }).success
    ).toBe(false)
  })

  it('rejects an extra field, so a raw provider message cannot ride along', () => {
    expect(
      SecondOpinionStateSchema.safeParse({
        ...base,
        status: 'running',
        providerMessage: 'raw body'
      }).success
    ).toBe(false)
  })
})

describe('second opinion output', () => {
  it('maps agreement to `agreed` with no reason', () => {
    expect(secondOpinionVerdict({ agrees: true })).toEqual({
      outcome: 'agreed',
      reasonL1: null
    })
  })

  it('maps disagreement to `disagreed` and keeps the trimmed L1 reason', () => {
    expect(secondOpinionVerdict({ agrees: false, reasonL1: '  这里用过去时也对。  ' })).toEqual({
      outcome: 'disagreed',
      reasonL1: '这里用过去时也对。'
    })
  })

  it('treats an empty disagreement reason as absent, never as empty chrome', () => {
    expect(secondOpinionVerdict({ agrees: false, reasonL1: '   ' })).toEqual({
      outcome: 'disagreed',
      reasonL1: null
    })
    expect(secondOpinionVerdict({ agrees: false })).toEqual({
      outcome: 'disagreed',
      reasonL1: null
    })
    expect(secondOpinionVerdict({ agrees: false, reasonL1: null })).toEqual({
      outcome: 'disagreed',
      reasonL1: null
    })
  })

  it('validates the model output shape and caps a runaway reason', () => {
    expect(SecondOpinionOutputSchema.parse({ agrees: true }).agrees).toBe(true)
    expect(SecondOpinionOutputSchema.parse({ agrees: true, reasonL1: null }).reasonL1).toBeNull()
    expect(SecondOpinionOutputSchema.safeParse({ agrees: 'yes' }).success).toBe(false)
    expect(
      SecondOpinionOutputSchema.safeParse({ agrees: false, reasonL1: '长'.repeat(201) }).success
    ).toBe(false)
  })
})
