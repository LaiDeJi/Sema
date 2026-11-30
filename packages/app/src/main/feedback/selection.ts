import { invalidFeedbackFields, reviewModeOf, type DocumentVersion } from '@sema/shared'

/**
 * The correctness run's one decision (docs/design/feedback-studio.md):
 *
 * - text matching a saved correctness report reuses it with no call;
 * - other changed text is a revision check against the latest such report;
 * - with no usable prior report it is a full review.
 *
 * Improvement versions are invisible here: they are not a correctness report
 * and must never become the base of a revision check. Legacy versions have no
 * mode and count as full correctness reviews.
 */
export type CorrectnessReviewPlan =
  | { action: 'reuse'; previous: DocumentVersion }
  | { action: 'revision'; previous: DocumentVersion }
  | { action: 'full' }

function usableCorrectness(version: DocumentVersion): boolean {
  if (reviewModeOf(version) !== 'correctness') return false
  if (!version.summaryL1 || !version.estimatedLevel) return false
  return (
    invalidFeedbackFields({
      summaryL1: version.summaryL1,
      issues: version.issues
    }).length === 0
  )
}

export function planCorrectnessReview(
  versions: readonly DocumentVersion[],
  text: string
): CorrectnessReviewPlan {
  const newestFirst = [...versions].reverse().filter(usableCorrectness)
  if (newestFirst.length === 0) return { action: 'full' }

  // Any saved correctness report computed on exactly this text can be reused,
  // including one the user reverted to after a later draft. Nothing is
  // floating: the chosen version stores the text it reviewed.
  const exact = newestFirst.find((version) => version.text === text)
  if (exact) return { action: 'reuse', previous: exact }

  return { action: 'revision', previous: newestFirst[0]! }
}
