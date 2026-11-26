import type { ConnectionRecord, DocumentMeta, ReasoningEffort } from '@sema/shared'

export interface FeedbackRunConfiguration {
  modelId: string
  effort?: ReasoningEffort
  providerOptions?: Record<string, unknown>
}

/**
 * Resolve a writing's footer overrides against the one app-level connection.
 * Main reads the persisted document, so the renderer never decides what reaches
 * the provider. An overridden model never mutates the saved connection or its
 * verification stamp.
 */
export function resolveFeedbackRunConfiguration(
  meta: Pick<DocumentMeta, 'modelId' | 'effort'>,
  connection: Pick<ConnectionRecord, 'modelId' | 'providerOptions'>
): FeedbackRunConfiguration {
  const effort = meta.effort
  const providerOptions =
    effort !== undefined
      ? { ...(connection.providerOptions ?? {}), reasoningEffort: effort }
      : connection.providerOptions

  return {
    modelId: meta.modelId ?? connection.modelId,
    ...(effort !== undefined ? { effort } : {}),
    ...(providerOptions !== undefined ? { providerOptions } : {})
  }
}
