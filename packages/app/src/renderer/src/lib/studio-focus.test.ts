import { describe, expect, it } from 'vitest'
import { editorFocusAction, type EditorFocusState } from './studio-focus'

const ready: EditorFocusState = {
  session: 'ready',
  hasDocument: true,
  feedbackHydrated: true,
  reviewing: false,
  running: false,
  panelVisible: false
}

describe('editor focus request', () => {
  it('waits for the document session to become ready', () => {
    expect(editorFocusAction({ ...ready, session: 'loading', hasDocument: false })).toBe('wait')
  })

  it('drops the request when there is no document', () => {
    expect(editorFocusAction({ ...ready, hasDocument: false })).toBe('drop')
    expect(editorFocusAction({ ...ready, session: 'error', hasDocument: false })).toBe('drop')
  })

  it('waits for the feedback registry before choosing the visible surface', () => {
    expect(editorFocusAction({ ...ready, feedbackHydrated: false })).toBe('wait')
  })

  it('focuses only the live editor', () => {
    expect(editorFocusAction(ready)).toBe('focus')
  })

  it('drops the request when review, a run, or the panel owns the surface', () => {
    expect(editorFocusAction({ ...ready, reviewing: true })).toBe('drop')
    expect(editorFocusAction({ ...ready, running: true })).toBe('drop')
    expect(editorFocusAction({ ...ready, panelVisible: true })).toBe('drop')
  })
})
