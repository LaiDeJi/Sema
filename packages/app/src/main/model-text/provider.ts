import {
  ModelAttemptNoteOutputSchema,
  ModelTextOutputSchema,
  type ModelAttemptNoteOutput,
  type ModelTextOutput
} from '@sema/shared'
import { createObjectStream, type ProviderDeps, type ProviderSnapshot } from '../llm/provider'
import type { ModelAttemptNoteProvider } from './attempt-note-controller'
import type { ModelTextProvider } from './run-controller'

/**
 * The model-text providers: the shared OpenAI-compatible object stream, one
 * strict schema each, over a run-start snapshot. They write nothing; the
 * controllers validate, settle, and (for the model text) store.
 */
export function createModelTextProvider(
  snapshot: ProviderSnapshot,
  deps: ProviderDeps = {}
): ModelTextProvider {
  const stream = createObjectStream(snapshot, ModelTextOutputSchema, deps)

  return {
    async stream(input): Promise<ModelTextOutput> {
      return ModelTextOutputSchema.parse(await stream.stream(input))
    }
  }
}

export function createModelAttemptNoteProvider(
  snapshot: ProviderSnapshot,
  deps: ProviderDeps = {}
): ModelAttemptNoteProvider {
  const stream = createObjectStream(snapshot, ModelAttemptNoteOutputSchema, deps)

  return {
    async stream(input): Promise<ModelAttemptNoteOutput> {
      return ModelAttemptNoteOutputSchema.parse(await stream.stream(input))
    }
  }
}
