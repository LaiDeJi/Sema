export type EditorFocusAction = 'wait' | 'focus' | 'drop'

export interface EditorFocusState {
  session: 'loading' | 'ready' | 'error'
  hasDocument: boolean
  feedbackHydrated: boolean
  reviewing: boolean
  running: boolean
  panelVisible: boolean
}

/**
 * A writing focus request is consumed only once the destination knows which
 * surface actually won: the live editor, review, a running call, or a panel.
 */
export function editorFocusAction(state: EditorFocusState): EditorFocusAction {
  if (state.session === 'loading') return 'wait'
  if (state.session !== 'ready' || !state.hasDocument) return 'drop'
  if (!state.feedbackHydrated) return 'wait'
  if (state.reviewing || state.running || state.panelVisible) return 'drop'
  return 'focus'
}
