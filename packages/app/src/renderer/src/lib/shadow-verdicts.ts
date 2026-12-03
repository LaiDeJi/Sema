import type { ShadowVerdict } from '@sema/shared'

const VERDICT_KEYS: Record<ShadowVerdict, string> = {
  atGoal: 'improvement.shadowVerdictAtGoal',
  closeToGoal: 'improvement.shadowVerdictCloseToGoal',
  notYetAtGoal: 'improvement.shadowVerdictNotYetAtGoal'
}

/** The locale key for a shadow verdict; the copy is verdict-specific, not drill. */
export function shadowVerdictKey(verdict: ShadowVerdict): string {
  return VERDICT_KEYS[verdict]
}
