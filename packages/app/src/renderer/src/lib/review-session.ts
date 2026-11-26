/**
 * Review has two independent pieces of state: which settled version's report
 * is available in the inspector, and whether that version's marked snapshot is
 * shown in the left pane. 回到写作 only closes the snapshot; the report, chosen
 * version, active issue, filter, and mark preference stay where they were.
 */
export interface ReviewSessionState {
  documentId: string | null
  /** The version whose report the inspector keeps available. */
  reportVersionId: string | null
  /** True while the left pane shows the immutable marked snapshot. */
  snapshotOpen: boolean
}

export type ReviewSessionAction =
  | { type: 'document'; documentId: string | null }
  | { type: 'settled'; versionId: string }
  | { type: 'back-to-writing' }
  | { type: 'view-feedback' }
  | { type: 'select-version'; versionId: string }
  | { type: 'start-run' }
  | { type: 'cancel-run'; versionId: string | null }

export function initialReviewSession(documentId: string | null): ReviewSessionState {
  return { documentId, reportVersionId: null, snapshotOpen: false }
}

export function reviewSessionReducer(
  state: ReviewSessionState,
  action: ReviewSessionAction
): ReviewSessionState {
  switch (action.type) {
    case 'document':
      return initialReviewSession(action.documentId)
    case 'settled':
      return { ...state, reportVersionId: action.versionId, snapshotOpen: true }
    case 'back-to-writing':
      return { ...state, snapshotOpen: false }
    case 'view-feedback':
      return { ...state, snapshotOpen: true }
    case 'select-version':
      return { ...state, reportVersionId: action.versionId, snapshotOpen: true }
    case 'start-run':
      return { ...state, snapshotOpen: false }
    case 'cancel-run':
      return action.versionId
        ? { ...state, reportVersionId: action.versionId, snapshotOpen: true }
        : { ...state, snapshotOpen: false }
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
