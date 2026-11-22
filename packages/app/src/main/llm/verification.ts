import { toConnectionView, type ConnectionView } from '@sema/shared'
import { applyRunVerification } from '../connection/verify'
import type { ConnectionStore } from '../connection/connections-store'
import type { SecretStore } from '../connection/save'

/**
 * Any successful run refreshes the connection's `verifiedAt`; auth and
 * model-not-found clear it (docs/design/llm-call-states.md:150-155). Feedback
 * and topics share this so the rail dot sees the same evidence.
 */
export type VerificationOutcome = 'success' | 'auth' | 'model'

/** What a run snapshotted at start; a Settings save mid-run is not retargeted. */
export interface VerificationSnapshot {
  connectionId: string
  modelId: string
  baseUrl: string
  apiKey: string | null
}

export interface VerificationDeps {
  connectionStore: ConnectionStore
  secretStore: SecretStore
  broadcastConnection: (view: ConnectionView) => void
}

export function createRunVerifier(
  deps: VerificationDeps
): (outcome: VerificationOutcome, snapshot: VerificationSnapshot) => Promise<void> {
  return async (outcome, snapshot) => {
    const { connection } = await deps.connectionStore.load()
    if (!connection) return
    // A Settings save during the run must not be verified by the old snapshot.
    if (
      connection.credentialId !== snapshot.connectionId ||
      connection.modelId !== snapshot.modelId ||
      connection.baseUrl !== snapshot.baseUrl
    ) {
      return
    }
    // A same-origin key rotation keeps the credential id; the run used the old
    // key, so its evidence must not stamp the new one.
    const currentKey = await deps.secretStore.read(connection.credentialId)
    if (currentKey !== snapshot.apiKey) return

    const update = applyRunVerification(connection, outcome, new Date().toISOString())
    if (!update.changed) return
    await deps.connectionStore.save(update.record)
    const hasKey = (await deps.secretStore.read(update.record.credentialId)) !== null
    deps.broadcastConnection(toConnectionView(update.record, hasKey))
  }
}
