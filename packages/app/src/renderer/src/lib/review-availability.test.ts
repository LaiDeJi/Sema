import { describe, expect, it } from 'vitest'
import type { DocumentVersion } from '@sema/shared'
import { invalidReviewFields, reviewIsDisplayable, reviewPresentation } from './review-availability'

function version(overrides: Partial<DocumentVersion> = {}): DocumentVersion {
  return {
    id: 'v1',
    documentId: 'd1',
    reviewedAt: '2026-11-28T08:11:27.000Z',
    text: 'The library owes its neighbors a quiet reading room.',
    issues: [
      {
        id: 'i1',
        quote: 'owes',
        start: 4,
        end: 8,
        category: '用词',
        suggestedFix: 'offers',
        explanationL1: '这里用 offer 更自然。'
      }
    ],
    summaryL1: '整体清楚，论点明确。',
    estimatedLevel: { framework: 'cefr', level: 'B1' },
    wordCount: 9,
    model: 'hy4-flash-free',
    elapsedMs: 4200,
    ...overrides
  }
}

describe('renderer review availability', () => {
  it('accepts a normal stored review', () => {
    expect(reviewIsDisplayable(version())).toBe(true)
    expect(invalidReviewFields(version())).toEqual([])
    expect(
      reviewPresentation(version(), { snapshotOpen: true, running: false, runFailed: false })
    ).toMatchObject({ available: true, unavailable: false, reviewing: true })
  })

  it('marks the observed invalid stored version unavailable in every surface', () => {
    const stored = version({
      summaryL1: 'test',
      issues: [
        {
          id: 'i1',
          quote: 'owes',
          start: 4,
          end: 8,
          category: '用词',
          suggestedFix: 'offers',
          explanationL1: '请确认字段名'
        },
        {
          id: 'i2',
          quote: 'quiet',
          start: 19,
          end: 24,
          category: '搭配',
          suggestedFix: 'peaceful',
          explanationL1: 'x'
        }
      ]
    })

    expect(reviewIsDisplayable(stored)).toBe(false)
    expect(invalidReviewFields(stored)).toEqual([
      'summaryL1',
      'issues.0.explanationL1',
      'issues.1.explanationL1'
    ])
    // The editor stays usable: no snapshot opens and no report action appears.
    expect(
      reviewPresentation(stored, { snapshotOpen: true, running: false, runFailed: false })
    ).toEqual({
      available: false,
      unavailable: true,
      reviewing: false,
      invalidFields: ['summaryL1', 'issues.0.explanationL1', 'issues.1.explanationL1']
    })
  })

  it('does not show an invalid version even when no session has opened it', () => {
    const stored = version({ summaryL1: 'test' })
    expect(
      reviewPresentation(stored, { snapshotOpen: false, running: false, runFailed: false })
    ).toMatchObject({ unavailable: true, reviewing: false })
  })

  it('keeps a fresh run from resurrecting an older report after failure', () => {
    expect(
      reviewPresentation(version(), { snapshotOpen: true, running: false, runFailed: true })
    ).toMatchObject({ available: true, reviewing: true })
  })
})

describe('improvement availability', () => {
  const improvement = version({
    mode: 'improvement',
    issues: [],
    summaryL1: undefined,
    estimatedLevel: undefined,
    improvement: {
      text: 'The library offers its neighbors a quiet reading room.',
      notesL1: ['用 offer 更自然。', '句子结构清楚。', '语气保持克制。'],
      goalLevel: { framework: 'cefr', level: 'B1' }
    }
  })

  it('accepts a complete improvement without correctness-only fields', () => {
    expect(reviewIsDisplayable(improvement)).toBe(true)
    expect(
      reviewPresentation(improvement, { snapshotOpen: true, running: false, runFailed: false })
    ).toMatchObject({ available: true, reviewing: true })
  })

  it('rejects placeholder teaching notes', () => {
    const stored = version({
      ...improvement,
      improvement: {
        ...improvement.improvement!,
        notesL1: ['test', '句子结构清楚。', '语气保持克制。']
      }
    })
    expect(reviewIsDisplayable(stored)).toBe(false)
    expect(invalidReviewFields(stored)).toEqual(['notesL1.0'])
  })

  it('keeps a short legacy improvement displayable so the pane can label it incomplete', () => {
    const stored = version({
      ...improvement,
      text: Array.from({ length: 280 }, (_, index) => `word${index}`).join(' '),
      improvement: {
        ...improvement.improvement!,
        text: Array.from({ length: 38 }, (_, index) => `short${index}`).join(' ')
      }
    })
    expect(reviewIsDisplayable(stored)).toBe(true)
    expect(invalidReviewFields(stored)).toEqual([])
  })
})
