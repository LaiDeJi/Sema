import { describe, expect, it } from 'vitest'
import {
  initialReviewSession,
  resolveReportVersionId,
  reviewSessionReducer,
  type ReviewSessionState
} from './review-session'

describe('review session', () => {
  it('keeps the settled report available after Back to writing and reopens it unchanged', () => {
    const versions = [{ id: 'v1' }, { id: 'v2' }]
    let state = initialReviewSession('d1')
    state = reviewSessionReducer(state, { type: 'settled', versionId: 'v2' })
    expect(state).toMatchObject({ reportVersionId: 'v2', snapshotOpen: true })

    state = reviewSessionReducer(state, { type: 'back-to-writing' })
    expect(state).toMatchObject({ reportVersionId: 'v2', snapshotOpen: false })
    expect(resolveReportVersionId(versions, state, null)).toBe('v2')

    state = reviewSessionReducer(state, { type: 'view-feedback' })
    expect(state).toMatchObject({ reportVersionId: 'v2', snapshotOpen: true })
    expect(resolveReportVersionId(versions, state, null)).toBe('v2')
  })

  it('offers the latest saved version on a fresh mount without another run', () => {
    const state = initialReviewSession('d1')
    expect(resolveReportVersionId([{ id: 'v1' }, { id: 'v2' }], state, null)).toBe('v2')
    expect(resolveReportVersionId([], state, null)).toBeNull()
  })

  it('switches versions and restores the previous report after a cancelled re-run', () => {
    let state = reviewSessionReducer(initialReviewSession('d1'), {
      type: 'settled',
      versionId: 'v2'
    })
    state = reviewSessionReducer(state, { type: 'select-version', versionId: 'v1' })
    expect(state).toMatchObject({ reportVersionId: 'v1', snapshotOpen: true })

    state = reviewSessionReducer(state, { type: 'start-run' })
    expect(state.snapshotOpen).toBe(false)
    state = reviewSessionReducer(state, { type: 'cancel-run', versionId: 'v1' })
    expect(state).toMatchObject({ reportVersionId: 'v1', snapshotOpen: true })
  })

  it('resets cleanly for a different document', () => {
    const previous: ReviewSessionState = {
      documentId: 'd1',
      reportVersionId: 'v1',
      snapshotOpen: true
    }
    expect(reviewSessionReducer(previous, { type: 'document', documentId: 'd2' })).toEqual(
      initialReviewSession('d2')
    )
  })
})
