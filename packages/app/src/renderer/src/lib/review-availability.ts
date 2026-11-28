import { invalidFeedbackFields, type DocumentVersion } from '@sema/shared'

/**
 * Whether a stored version may be rendered as a review. A version saved before
 * the invalid-content gate existed can contain placeholder prose, a bare test
 * word, or a schema field name; it is kept on disk but shown only as an
 * unavailable review with the existing Review again action.
 */
export function invalidReviewFields(
  version: Pick<DocumentVersion, 'summaryL1' | 'issues'> | null | undefined
): string[] {
  return version ? invalidFeedbackFields(version) : []
}

export function reviewIsDisplayable(
  version: Pick<DocumentVersion, 'summaryL1' | 'issues'> | null | undefined
): version is DocumentVersion {
  return version !== null && version !== undefined && invalidReviewFields(version).length === 0
}

export interface ReviewPresentation {
  /** The version is valid and may be shown as a report. */
  available: boolean
  /** A stored version exists but its report is invalid. */
  unavailable: boolean
  /** The left pane may show the immutable marked snapshot. */
  reviewing: boolean
  /** View feedback / version selection may open the report. */
  reportAvailable: boolean
  /** Detector field paths for the unavailable state; empty when valid. */
  invalidFields: string[]
}

/**
 * The one decision the studio and inspector share. `reportAvailable` already
 * includes a failed live run: a failed run never leaves an older report looking
 * current, while an invalid stored version never opens at all.
 */
export function reviewPresentation(
  version: Pick<DocumentVersion, 'summaryL1' | 'issues'> | null,
  state: { snapshotOpen: boolean; running: boolean; runFailed: boolean }
): ReviewPresentation {
  const invalidFields = invalidReviewFields(version)
  const available = version !== null && invalidFields.length === 0
  return {
    available,
    unavailable: version !== null && invalidFields.length > 0,
    reviewing: available && state.snapshotOpen && !state.running,
    reportAvailable: available && !state.running && !state.runFailed,
    invalidFields
  }
}
