import { useCallback, useState } from 'react'

interface ReviewUiState {
  documentId: string | null
  activeIssueId: string | null
  categoryFilter: string | null
  showAllMarks: boolean
}

export interface ReviewUi {
  activeIssueId: string | null
  categoryFilter: string | null
  showAllMarks: boolean
  update: (
    patch: Partial<Pick<ReviewUiState, 'activeIssueId' | 'categoryFilter' | 'showAllMarks'>>
  ) => void
  reset: () => void
}

function clean(documentId: string | null): ReviewUiState {
  return { documentId, activeIssueId: null, categoryFilter: null, showAllMarks: true }
}

/**
 * Review-only view state. A document switch derives a clean state during
 * render instead of resetting it in an effect, so a newly opened draft can
 * never inherit another document's active issue or category filter.
 */
export function useReviewUi(documentId: string | null): ReviewUi {
  const [stored, setStored] = useState<ReviewUiState>(() => clean(documentId))
  const state = stored.documentId === documentId ? stored : clean(documentId)

  const update = useCallback<ReviewUi['update']>(
    (patch) => {
      setStored((current) => ({
        ...(current.documentId === documentId ? current : clean(documentId)),
        ...patch
      }))
    },
    [documentId]
  )

  const reset = useCallback(() => setStored(clean(documentId)), [documentId])

  return {
    activeIssueId: state.activeIssueId,
    categoryFilter: state.categoryFilter,
    showAllMarks: state.showAllMarks,
    update,
    reset
  }
}
