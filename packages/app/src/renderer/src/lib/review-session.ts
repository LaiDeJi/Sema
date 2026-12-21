import type { ReviewMode } from '@sema/shared'

/**
 * The visible writing workspace. Writing is explicit: it is never inferred
 * from whether a report snapshot happens to be open, so ticking a review mode
 * with no saved result stays on that mode.
 */
export type StudioWorkspace = 'writing' | ReviewMode | 'model'

/**
 * Review has four independent pieces of state: which workspace is visible,
 * which review mode is remembered, which settled version's report is
 * available, and whether that version's snapshot is shown. 回到写作 only
 * closes the snapshot and shows the live editor; the mode, report, chosen
 * version, active issue, filter, and mark preference stay where they were.
 */
export interface ReviewSessionState {
  documentId: string | null
  /** The explicit studio workspace; correctness and improvement never mix panes. */
  workspace: StudioWorkspace
  /** The remembered review task; 写作 keeps it for the next reopen. */
  mode: ReviewMode
  /** The version whose report the inspector keeps available. */
  reportVersionId: string | null
  /** True while the left pane shows the immutable marked snapshot. */
  snapshotOpen: boolean
}

export type ReviewSessionAction =
  | { type: 'document'; documentId: string | null; mode?: ReviewMode }
  | { type: 'settled'; versionId: string; mode?: ReviewMode }
  | { type: 'back-to-writing' }
  | { type: 'view-feedback' }
  | { type: 'select-version'; versionId: string; mode?: ReviewMode }
  | { type: 'change-mode'; mode: ReviewMode; versionId: string | null }
  /** The fourth tab (ADR-0011): a topic's model text, never a review mode. */
  | { type: 'show-model' }
  | { type: 'start-run'; mode?: ReviewMode }
  | { type: 'cancel-run'; versionId: string | null; mode?: ReviewMode }

export function initialReviewSession(
  documentId: string | null,
  mode: ReviewMode = 'correctness'
): ReviewSessionState {
  return {
    documentId,
    workspace: 'writing',
    mode,
    reportVersionId: null,
    snapshotOpen: false
  }
}

export function reviewSessionReducer(
  state: ReviewSessionState,
  action: ReviewSessionAction
): ReviewSessionState {
  switch (action.type) {
    case 'document':
      return initialReviewSession(action.documentId, action.mode ?? 'correctness')
    case 'settled':
      return {
        ...state,
        workspace: action.mode ?? state.mode,
        mode: action.mode ?? state.mode,
        reportVersionId: action.versionId,
        snapshotOpen: true
      }
    case 'back-to-writing':
      return { ...state, workspace: 'writing', snapshotOpen: false }
    case 'view-feedback':
      // 查看反馈 is always the saved correctness report, never the remembered
      // improvement task. A remembered correctness version reopens unchanged; a
      // improvement id cannot resolve in correctness mode and falls back to the
      // latest correctness result when rendered.
      return {
        ...state,
        workspace: 'correctness',
        mode: 'correctness',
        reportVersionId: state.mode === 'correctness' ? state.reportVersionId : null,
        snapshotOpen: true
      }
    case 'select-version':
      return {
        ...state,
        workspace: action.mode ?? state.mode,
        mode: action.mode ?? state.mode,
        reportVersionId: action.versionId,
        snapshotOpen: true
      }
    case 'change-mode':
      // A tab click always selects its workspace. With a saved result the
      // latest snapshot opens; without one the mode stays selected and the
      // surface shows its empty panel.
      return action.versionId
        ? {
            ...state,
            workspace: action.mode,
            mode: action.mode,
            reportVersionId: action.versionId,
            snapshotOpen: true
          }
        : {
            ...state,
            workspace: action.mode,
            mode: action.mode,
            reportVersionId: null,
            snapshotOpen: false
          }
    case 'show-model':
      // The model tab is a workspace of its own; the remembered review mode
      // and report stay untouched for the way back.
      return { ...state, workspace: 'model', snapshotOpen: false }
    case 'start-run':
      // The run owns the loading surface while the workspace it belongs to
      // stays selected.
      return { ...state, mode: action.mode ?? state.mode, snapshotOpen: false }
    case 'cancel-run':
      return action.versionId
        ? {
            ...state,
            workspace: action.mode ?? state.mode,
            mode: action.mode ?? state.mode,
            reportVersionId: action.versionId,
            snapshotOpen: true
          }
        : { ...state, mode: action.mode ?? state.mode, snapshotOpen: false }
  }
}

/**
 * The version shown in the report: an explicit pick wins, then the live
 * settle, then the latest stored version. A fresh mount with saved versions
 * therefore has a report available without a new paid review.
 */
export function resolveReportVersionId(
  versions: readonly { id: string }[],
  state: ReviewSessionState,
  runVersionId: string | null
): string | null {
  if (state.reportVersionId && versions.some((version) => version.id === state.reportVersionId)) {
    return state.reportVersionId
  }
  if (runVersionId && versions.some((version) => version.id === runVersionId)) return runVersionId
  return versions.at(-1)?.id ?? null
}

/**
 * A settled run opens its workspace only when it settled during this mount.
 * Rehydration after navigation is a read of an already-settled run, not a new
 * settle; it must not pop a workspace open under the learner.
 */
export function shouldAutoOpenSettledRun(input: {
  runId: string | null
  status: string | null
  freshRunId: string | null
  adoptedRunId: string | null
}): boolean {
  if (input.runId === null || input.freshRunId !== input.runId) return false
  if (input.status !== 'settled' && input.status !== 'settled-empty') return false
  return input.adoptedRunId !== input.runId
}
