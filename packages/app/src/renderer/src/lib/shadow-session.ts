import type { ShadowJudgement } from '@sema/shared'

/**
 * 自己写一遍's renderer session state (docs/adr/0005). One entry per improvement
 * version, keyed by the version id. It exists so an accidental navigation away
 * does not destroy the learner's latest attempt, and it dies with the app
 * process: no disk write, no attempt history, no second copy of the text.
 */
export type ShadowStage = 'writing' | 'compare'

export interface ShadowSession {
  /** Null while the pane is in its normal two-column view. */
  stage: ShadowStage | null
  /** The latest attempt only; a new edit replaces it. */
  attempt: string
  /** Follow-along mode: the exemplar stays open while writing continues. */
  peekPinned: boolean
  /** The latest opt-in judgement for this attempt, if one settled. */
  judgement: ShadowJudgement | null
  /** The in-flight judgement run, so a remount can reattach. */
  judgeRunId: string | null
}

const EMPTY: ShadowSession = {
  stage: null,
  attempt: '',
  peekPinned: false,
  judgement: null,
  judgeRunId: null
}

const sessions = new Map<string, ShadowSession>()

export function shadowSessionFor(versionId: string): ShadowSession {
  return sessions.get(versionId) ?? EMPTY
}

/** Merge one patch and return the stored entry; the store holds the latest only. */
export function updateShadowSession(
  versionId: string,
  patch: Partial<ShadowSession>
): ShadowSession {
  const next: ShadowSession = { ...shadowSessionFor(versionId), ...patch }
  sessions.set(versionId, next)
  return next
}

/**
 * `退出` returns to the normal pane. The attempt and any judgement survive so
 * re-entering does not destroy the work; only the activity chrome is collapsed.
 */
export function exitShadowSession(versionId: string): ShadowSession {
  return updateShadowSession(versionId, { stage: null, peekPinned: false })
}

/**
 * Editing the attempt invalidates a judgement made on the old text. A no-op
 * change keeps the judgement, so a controlled input's repeated events do not
 * discard a result without a real edit.
 */
export function editShadowAttempt(versionId: string, attempt: string): ShadowSession {
  const current = shadowSessionFor(versionId)
  return updateShadowSession(versionId, {
    attempt,
    ...(attempt !== current.attempt ? { judgement: null } : {})
  })
}
