import { SecondOpinionOutputSchema, type SecondOpinionOutput } from '@sema/shared'
import { createObjectStream, type ProviderDeps, type ProviderSnapshot } from '../feedback/provider'
import type { SecondOpinionProvider } from './run-controller'

/**
 * The second opinion's provider: the shared OpenAI-compatible object stream,
 * one tiny schema, and the run-start snapshot. It writes nothing; the engine
 * maps success and failure to the three settle outcomes.
 */
export function createSecondOpinionProvider(
  snapshot: ProviderSnapshot,
  deps: ProviderDeps = {}
): SecondOpinionProvider {
  const stream = createObjectStream(snapshot, SecondOpinionOutputSchema, deps)

  return {
    async stream(input): Promise<SecondOpinionOutput> {
      return SecondOpinionOutputSchema.parse(await stream.stream(input))
    }
  }
}
