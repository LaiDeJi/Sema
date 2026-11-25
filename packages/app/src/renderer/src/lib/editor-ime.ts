/**
 * Chromium can emit the compositionend before the Enter keydown that commits
 * an IME candidate. ProseMirror ignores that Enter only on Safari, so the
 * renderer closes the same gap for every platform.
 */
export const IME_ENTER_GUARD_MS = 50

export interface EnterKeyLike {
  key: string
  isComposing?: boolean
  keyCode?: number
}

export function isImeCommitEnter(
  event: EnterKeyLike,
  compositionEndedAt: number | null,
  now: number
): boolean {
  if (event.key !== 'Enter') return false
  if (event.isComposing || event.keyCode === 229) return true
  return compositionEndedAt !== null && now - compositionEndedAt < IME_ENTER_GUARD_MS
}
