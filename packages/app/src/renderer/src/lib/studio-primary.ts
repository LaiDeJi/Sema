import type { ReviewMode } from '@sema/shared'

export type StudioPrimaryAction = 'cancel' | 'view-result' | 'start'

export interface StudioPrimaryState {
  running: boolean
  mode: ReviewMode
  /** A saved report exists for the current mode. */
  hasReport: boolean
  /** The live text exactly matches a saved correctness report. */
  correctnessTextUnchanged: boolean
  /** A report snapshot is open; 查看结果 belongs only to the live editor. */
  reviewing: boolean
}

/**
 * One primary action for the docbar:
 * - a live run only cancels;
 * - unchanged correctness text in the live editor opens the saved result with
 *   no call;
 * - every other state starts the explicit mode action.
 */
export function studioPrimaryAction(state: StudioPrimaryState): StudioPrimaryAction {
  if (state.running) return 'cancel'
  if (
    state.mode === 'correctness' &&
    state.hasReport &&
    state.correctnessTextUnchanged &&
    !state.reviewing
  ) {
    return 'view-result'
  }
  return 'start'
}
