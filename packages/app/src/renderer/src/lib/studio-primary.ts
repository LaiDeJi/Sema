import type { ReviewMode } from '@sema/shared'
import type { StudioWorkspace } from './review-session'

export type StudioPrimaryAction = 'cancel' | 'view-result' | 'check' | 'improve'

export interface StudioPrimaryState {
  running: boolean
  /** The visible workspace owns the action; remembered mode never does. */
  workspace: StudioWorkspace
  /** A saved correctness report exists somewhere in the document. */
  hasCorrectnessReport: boolean
  /** A saved improvement exists somewhere in the document. */
  hasImprovementReport: boolean
  /** The live text exactly matches a saved correctness report. */
  correctnessTextUnchanged: boolean
  /** A report snapshot is open; 查看结果 belongs only to the live editor. */
  reviewing: boolean
}

/**
 * One primary action for the docbar:
 * - a live run only cancels;
 * - Writing always starts a correctness check, with improvement as its second
 *   visible action, so returning from either workspace cannot leave the hidden
 *   remembered mode in charge;
 * - the correctness workspace may open an unchanged saved result or check again;
 * - the improvement workspace always improves again.
 */
export function studioPrimaryAction(state: StudioPrimaryState): StudioPrimaryAction {
  if (state.running) return 'cancel'
  if (state.workspace === 'writing') return 'check'
  if (state.workspace === 'improvement') return 'improve'
  if (state.hasCorrectnessReport && state.correctnessTextUnchanged && !state.reviewing) {
    return 'view-result'
  }
  return 'check'
}

/** The translation key for the primary label in its visible workspace. */
export function studioPrimaryLabelKey(
  action: StudioPrimaryAction,
  state: Pick<StudioPrimaryState, 'workspace' | 'hasCorrectnessReport' | 'hasImprovementReport'>
): string {
  switch (action) {
    case 'cancel':
      return 'feedback.cancel'
    case 'view-result':
      return 'feedback.viewResult'
    case 'improve':
      return state.hasImprovementReport ? 'feedback.improveAgain' : 'feedback.improve'
    case 'check':
      return state.workspace === 'writing'
        ? 'actions.getFeedback'
        : state.hasCorrectnessReport
          ? 'feedback.checkAgain'
          : 'actions.getFeedback'
  }
}

/** Writing's second visible action: improve to goal level. */
export function studioSecondaryAction(state: StudioPrimaryState): StudioPrimaryAction | null {
  if (state.running || state.workspace !== 'writing') return null
  return 'improve'
}

/** The mode a primary/secondary action starts. */
export function studioActionMode(action: StudioPrimaryAction): ReviewMode | null {
  if (action === 'check' || action === 'view-result') return 'correctness'
  if (action === 'improve') return 'improvement'
  return null
}
