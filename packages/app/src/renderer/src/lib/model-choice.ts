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

/** The first plausible text model, falling back to the endpoint's first entry. */
export function chooseDefaultModel(models: readonly string[]): string | undefined {
  return models.find((model) => !looksNonChatModel(model)) ?? models[0]
}
