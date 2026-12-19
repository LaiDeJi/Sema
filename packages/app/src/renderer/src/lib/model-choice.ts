import type { TFunction } from 'i18next'
import { effortLabelKey, type ConnectionView, type ReasoningEffort } from '@sema/shared'

/**
 * Model lists often include embeddings, speech, image, and moderation models
 * before a text model. Saving a new provider connection should not preselect a
 * model that cannot answer a chat completion request.
 */
const NON_CHAT_SEGMENT =
  /(?:^|[-_/.])(audio|bge|dall-e|embed|embedding|embeddings|e5|gte|image|images|moderation|nomic|realtime|rerank|sdxl|speech|stable-diffusion|sora|transcrib\w*|tts|video|videos|voyage|whisper)(?:[-_/.]|$)/iu

export function looksNonChatModel(modelId: string): boolean {
  return NON_CHAT_SEGMENT.test(modelId)
}

/// The saved non-secret catalog a picker hydrates from, or null to probe.
export function savedModelCatalog(
  connection: Pick<ConnectionView, 'modelCatalog'> | null
): string[] | null {
  const models = connection?.modelCatalog?.models
  return models !== undefined && models.length > 0 ? models : null
}

/** Endpoint-reported efforts from the validated saved catalog, if any. */
export function savedModelEfforts(
  connection: Pick<ConnectionView, 'modelCatalog'> | null
): Record<string, string[]> {
  return connection?.modelCatalog?.efforts ?? {}
}

/**
 * Cheap renderer pre-check for an automatic catalog probe. Main re-checks
 * authoritatively against the stored key before any network call; this only
 * spares a pointless round trip for no connection or a keyless remote one.
 */
export function canAutoFetchModelCatalog(
  connection: Pick<ConnectionView, 'requiresKey' | 'hasKey'> | null
): boolean {
  return connection !== null && (!connection.requiresKey || connection.hasKey)
}

/** The first plausible text model, falling back to the endpoint's first entry. */
export function chooseDefaultModel(models: readonly string[]): string | undefined {
  return models.find((model) => !looksNonChatModel(model)) ?? models[0]
}

/** Translated label for a known effort id; a provider id shows as written. */
export function effortLabel(t: TFunction, id: ReasoningEffort): string {
  const key = effortLabelKey(id)
  return key === null ? id : t(key)
}
