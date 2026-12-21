import { describe, expect, it } from 'vitest'
import {
  initialReviewSession,
  resolveReportVersionId,
  reviewSessionReducer,
  shouldAutoOpenSettledRun,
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
      workspace: 'correctness',
      mode: 'correctness',
      reportVersionId: 'v1',
      snapshotOpen: true
    }
    expect(reviewSessionReducer(previous, { type: 'document', documentId: 'd2' })).toEqual(
      initialReviewSession('d2')
    )
  })
})

describe('mode transitions', () => {
  it('adopts the mode of a settled run and opens its snapshot', () => {
    const state = reviewSessionReducer(initialReviewSession('d1'), {
      type: 'settled',
      versionId: 'v2',
      mode: 'improvement'
    })
    expect(state).toMatchObject({ mode: 'improvement', reportVersionId: 'v2', snapshotOpen: true })
  })

  it('selects an empty mode without pretending the workspace is writing', () => {
    let state = reviewSessionReducer(initialReviewSession('d1', 'correctness'), {
      type: 'settled',
      versionId: 'v1'
    })
    state = reviewSessionReducer(state, {
      type: 'change-mode',
      mode: 'improvement',
      versionId: null
    })
    expect(state).toMatchObject({
      workspace: 'improvement',
      mode: 'improvement',
      reportVersionId: null,
      snapshotOpen: false
    })
  })

  it('keeps an empty mode selected when its tab is clicked again', () => {
    const empty = reviewSessionReducer(initialReviewSession('d1'), {
      type: 'change-mode',
      mode: 'improvement',
      versionId: null
    })
    const again = reviewSessionReducer(empty, {
      type: 'change-mode',
      mode: 'improvement',
      versionId: null
    })
    expect(again).toEqual(empty)
  })

  it('opens the chosen mode’s saved result and selects its workspace', () => {
    const state = reviewSessionReducer(initialReviewSession('d1', 'correctness'), {
      type: 'change-mode',
      mode: 'improvement',
      versionId: 'v2'
    })
    expect(state).toMatchObject({
      workspace: 'improvement',
      mode: 'improvement',
      reportVersionId: 'v2',
      snapshotOpen: true
    })
  })

  it('moves the workspace with an explicit version choice', () => {
    const state = reviewSessionReducer(initialReviewSession('d1'), {
      type: 'select-version',
      versionId: 'v3',
      mode: 'improvement'
    })
    expect(state).toMatchObject({
      workspace: 'improvement',
      mode: 'improvement',
      reportVersionId: 'v3',
      snapshotOpen: true
    })
  })

  it('keeps the visible workspace while a run starts and closes the snapshot', () => {
    let state = reviewSessionReducer(initialReviewSession('d1', 'improvement'), {
      type: 'change-mode',
      mode: 'improvement',
      versionId: 'v1'
    })
    state = reviewSessionReducer(state, { type: 'start-run', mode: 'improvement' })
    expect(state).toMatchObject({
      workspace: 'improvement',
      mode: 'improvement',
      reportVersionId: 'v1',
      snapshotOpen: false
    })
  })

  it('restores the report workspace after a cancelled re-run', () => {
    let state = reviewSessionReducer(initialReviewSession('d1'), {
      type: 'settled',
      versionId: 'v1'
    })
    state = reviewSessionReducer(state, { type: 'start-run' })
    state = reviewSessionReducer(state, { type: 'cancel-run', versionId: 'v1' })
    expect(state).toMatchObject({
      workspace: 'correctness',
      mode: 'correctness',
      reportVersionId: 'v1',
      snapshotOpen: true
    })
  })

  it('returns to the correctness workspace when viewing saved feedback', () => {
    let state = reviewSessionReducer(initialReviewSession('d1', 'improvement'), {
      type: 'settled',
      versionId: 'v2',
      mode: 'improvement'
    })
    state = reviewSessionReducer(state, { type: 'back-to-writing' })
    state = reviewSessionReducer(state, { type: 'view-feedback' })
    expect(state).toMatchObject({
      workspace: 'correctness',
      mode: 'correctness',
      reportVersionId: null,
      snapshotOpen: true
    })
    expect(resolveReportVersionId([{ id: 'v1' }], state, null)).toBe('v1')
  })
})

describe('writing workspace route', () => {
  it('starts a document in Writing with correctness, not the newest saved mode', () => {
    expect(initialReviewSession('d1')).toMatchObject({
      workspace: 'writing',
      mode: 'correctness',
      reportVersionId: null
    })
  })

  it('does not auto-open a settled run rehydrated after mount', () => {
    expect(
      shouldAutoOpenSettledRun({
        runId: 'run-1',
        status: 'settled',
        freshRunId: null,
        adoptedRunId: null
      })
    ).toBe(false)
  })

  it('auto-opens only a run that settled in this mount', () => {
    expect(
      shouldAutoOpenSettledRun({
        runId: 'run-1',
        status: 'settled-empty',
        freshRunId: 'run-1',
        adoptedRunId: null
      })
    ).toBe(true)
    expect(
      shouldAutoOpenSettledRun({
        runId: 'run-1',
        status: 'settled',
        freshRunId: 'run-1',
        adoptedRunId: 'run-1'
      })
    ).toBe(false)
  })

  it('keeps the selected review task when 写作 returns to the live editor', () => {
    let state = reviewSessionReducer(initialReviewSession('d1', 'improvement'), {
      type: 'settled',
      versionId: 'v1'
    })
    state = reviewSessionReducer(state, { type: 'back-to-writing' })
    expect(state).toMatchObject({
      workspace: 'writing',
      mode: 'improvement',
      reportVersionId: 'v1',
      snapshotOpen: false
    })
  })

  it('reopens the remembered mode after 写作, even when it was already selected', () => {
    let state = reviewSessionReducer(initialReviewSession('d1'), {
      type: 'settled',
      versionId: 'v2',
      mode: 'improvement'
    })
    state = reviewSessionReducer(state, { type: 'back-to-writing' })
    expect(state.workspace).toBe('writing')

    state = reviewSessionReducer(state, {
      type: 'change-mode',
      mode: 'improvement',
      versionId: 'v2'
    })
    expect(state).toMatchObject({
      workspace: 'improvement',
      mode: 'improvement',
      reportVersionId: 'v2',
      snapshotOpen: true
    })
    expect(resolveReportVersionId([{ id: 'v2' }], state, null)).toBe('v2')
  })

  it('opens the latest saved correctness result when checking errors', () => {
    let state = reviewSessionReducer(initialReviewSession('d1', 'improvement'), {
      type: 'settled',
      versionId: 'v2',
      mode: 'improvement'
    })
    state = reviewSessionReducer(state, { type: 'back-to-writing' })
    state = reviewSessionReducer(state, {
      type: 'change-mode',
      mode: 'correctness',
      versionId: 'v1'
    })
    expect(state).toMatchObject({
      workspace: 'correctness',
      mode: 'correctness',
      reportVersionId: 'v1',
      snapshotOpen: true
    })
  })

  it('shows the model workspace without disturbing the remembered review mode', () => {
    let state = reviewSessionReducer(initialReviewSession('d1'), {
      type: 'settled',
      versionId: 'v2',
      mode: 'improvement'
    })
    state = reviewSessionReducer(state, { type: 'show-model' })
    expect(state).toMatchObject({
      workspace: 'model',
      mode: 'improvement',
      reportVersionId: 'v2',
      snapshotOpen: false
    })
    state = reviewSessionReducer(state, { type: 'back-to-writing' })
    expect(state.workspace).toBe('writing')
  })
})
