import { describe, expect, it } from 'vitest'
import type { DocumentVersion } from '@sema/shared'
import { planCorrectnessReview } from './selection'

function correctness(
  id: string,
  text: string,
  overrides: Partial<DocumentVersion> = {}
): DocumentVersion {
  return {
    id,
    documentId: 'd1',
    reviewedAt: '2026-11-21T08:00:00.000Z',
    text,
    issues: [],
    summaryL1: '整体清楚。',
    estimatedLevel: { framework: 'cefr', level: 'B1' },
    wordCount: 5,
    model: 'model-a',
    elapsedMs: 1000,
    ...overrides
  }
}

function improvement(id: string, text: string): DocumentVersion {
  return {
    id,
    documentId: 'd1',
    reviewedAt: '2026-11-21T09:00:00.000Z',
    mode: 'improvement',
    text,
    issues: [],
    wordCount: 5,
    model: 'model-a',
    elapsedMs: 1000,
    improvement: {
      text: 'A polished version.',
      notesL1: ['提示一。', '提示二。', '提示三。'],
      goalLevel: { framework: 'cefr', level: 'B1' }
    }
  }
}

describe('correctness review planning', () => {
  it('reuses the saved report when the text is unchanged', () => {
    const plan = planCorrectnessReview(
      [correctness('v1', 'Last weekend I go home.')],
      'Last weekend I go home.'
    )
    expect(plan).toMatchObject({ action: 'reuse', previous: { id: 'v1' } })
  })

  it('reuses any saved report computed on exactly this text, even after reverting', () => {
    const plan = planCorrectnessReview(
      [
        correctness('v1', 'First draft.'),
        correctness('v2', 'Second draft.'),
        correctness('v3', 'Third draft.')
      ],
      'First draft.'
    )
    expect(plan).toMatchObject({ action: 'reuse', previous: { id: 'v1' } })
  })

  it('runs a revision check against the latest correctness report when text changed', () => {
    const plan = planCorrectnessReview(
      [
        correctness('v1', 'Last weekend I go home.'),
        correctness('v2', 'Last weekend I went home.')
      ],
      'Last weekend I went home and stayed in.'
    )
    expect(plan).toMatchObject({ action: 'revision', previous: { id: 'v2' } })
  })

  it('runs a full review when no prior correctness report exists', () => {
    expect(planCorrectnessReview([], 'A first draft.')).toEqual({ action: 'full' })
    expect(planCorrectnessReview([improvement('v1', 'A first draft.')], 'A first draft.')).toEqual({
      action: 'full'
    })
  })

  it('never uses an improvement version as the base of a revision check', () => {
    const plan = planCorrectnessReview(
      [
        correctness('v1', 'First draft.'),
        improvement('v2', 'First draft.'),
        correctness('v3', 'Second draft.')
      ],
      'Third draft.'
    )
    expect(plan).toMatchObject({ action: 'revision', previous: { id: 'v3' } })
  })

  it('treats a legacy version without a mode as a full correctness report', () => {
    const legacy = correctness('v1', 'Same text.')
    const plan = planCorrectnessReview([legacy], 'Same text.')
    expect(plan).toMatchObject({ action: 'reuse', previous: { id: 'v1' } })
  })

  it('skips an unusable placeholder report instead of reusing it', () => {
    const plan = planCorrectnessReview(
      [correctness('v1', 'Same text.', { summaryL1: 'test' }), correctness('v2', 'An older text.')],
      'Same text.'
    )
    expect(plan).toMatchObject({ action: 'revision', previous: { id: 'v2' } })
  })
})
