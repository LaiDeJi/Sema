import type { ModelAttemptNoteOutput } from '@sema/shared'

/**
 * Typing practice's renderer session state (docs/design/model-text.md,
 * ADR-0011). One entry per `(profileId, topicKey)` — the latest attempt only.
 * It survives navigation inside the app session and dies on restart: no disk
 * write, no attempt history, never in a document, journal, or log.
 */
export type ModelPracticeStage = 'writing' | 'compare'

export interface ModelPracticeSession {
  /** Null while the pane is in its normal read view. */
  stage: ModelPracticeStage | null
  /** The latest typed reproduction; a new edit replaces it. */
  attempt: string
  /** Follow-along mode: the model text stays open while typing continues. */
  peekPinned: boolean
  /** The latest opt-in short note for this attempt, if one settled. */
  note: ModelAttemptNoteOutput | null
  /** The in-flight note run, so a remount can reattach. */
  noteRunId: string | null
}

const EMPTY: ModelPracticeSession = {
  stage: null,
  attempt: '',
  peekPinned: false,
  note: null,
  noteRunId: null
}

const sessions = new Map<string, ModelPracticeSession>()

export function modelSessionKey(profileId: string, topicKey: string): string {
  return `${profileId}\u0000${topicKey}`
}

export function modelSessionFor(profileId: string, topicKey: string): ModelPracticeSession {
  return sessions.get(modelSessionKey(profileId, topicKey)) ?? EMPTY
}

export function updateModelSession(
  profileId: string,
  topicKey: string,
  patch: Partial<ModelPracticeSession>
): ModelPracticeSession {
  const next: ModelPracticeSession = { ...modelSessionFor(profileId, topicKey), ...patch }
  sessions.set(modelSessionKey(profileId, topicKey), next)
  return next
}

/** Exit returns to the read view; the attempt and note survive for re-entry. */
export function exitModelSession(profileId: string, topicKey: string): ModelPracticeSession {
  return updateModelSession(profileId, topicKey, { stage: null, peekPinned: false })
}

/** Editing the attempt invalidates a note made on the old text. */
export function editModelAttempt(
  profileId: string,
  topicKey: string,
  attempt: string
): ModelPracticeSession {
  const current = modelSessionFor(profileId, topicKey)
  return updateModelSession(profileId, topicKey, {
    attempt,
    ...(attempt !== current.attempt ? { note: null } : {})
  })
}
