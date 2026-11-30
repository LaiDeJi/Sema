import {
  invalidFeedbackFields,
  invalidImprovementFields,
  reviewModeOf,
  type DocumentVersion
} from '@sema/shared'

type DisplayableVersion = Pick<
  DocumentVersion,
  'mode' | 'summaryL1' | 'estimatedLevel' | 'issues' | 'improvement'
>

/**
 * Whether a stored version may be rendered. Correctness reports keep the
 * invalid-content gate; improvement versions check their own payload. A version
 * saved before either mode existed has no mode and is a correctness report.
 */
export function invalidReviewFields(version: DisplayableVersion | null | undefined): string[] {
  if (!version) return []
  if (reviewModeOf(version) === 'improvement') {
    return invalidImprovementFields(version.improvement ?? { text: '', notesL1: [] })
  }

  const invalid: string[] = []
  if (!version.summaryL1) invalid.push('summaryL1')
  else {
    invalid.push(
      ...invalidFeedbackFields({
        summaryL1: version.summaryL1,
        issues: version.issues
      })
    )
  }
  if (!version.estimatedLevel) invalid.push('estimatedLevel')
  return invalid
}

export function reviewIsDisplayable(
  version: DisplayableVersion | null | undefined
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
  /** Detector field paths for the unavailable state; empty when valid. */
  invalidFields: string[]
}

/**
 * The one decision the studio and inspector share. A failed live run never
 * leaves an older report looking current, while an invalid stored version
 * never opens at all.
 */
export function reviewPresentation(
  version: DisplayableVersion | null,
  state: { snapshotOpen: boolean; running: boolean; runFailed: boolean }
): ReviewPresentation {
  const invalidFields = invalidReviewFields(version)
  const available = version !== null && invalidFields.length === 0
  return {
    available,
    unavailable: version !== null && invalidFields.length > 0,
    reviewing: available && state.snapshotOpen && !state.running,
    invalidFields
  }
}
