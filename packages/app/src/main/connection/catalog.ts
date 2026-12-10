import {
  connectionCatalogIsCurrent,
  connectionRecordCatalogEvidence,
  isLocalOrigin,
  normalizeConnectionModels,
  type ConnectionRecord,
  type ProbeResult
} from '@sema/shared'

/**
 * Lazy backfill for connections saved before the model catalog existed, and
 * the forced refresh Settings requests when the connection tab opens.
 *
 * The probe uses only the stored key (read by main) and the saved endpoint
 * headers. A failure writes nothing, so reopening Settings or the writing model
 * picker retries; a success commits the non-secret list through the same
 * atomic record write as every other connection change.
 */
export interface ConnectionCatalogSecretStore {
  read(credentialId: string): Promise<string | null>
}

export interface ConnectionCatalogDeps {
  writeRecord(record: ConnectionRecord): Promise<void>
  secrets: ConnectionCatalogSecretStore
  /** Main's `/models` probe; the caller logs a failure it performs. */
  probe(record: ConnectionRecord, apiKey: string | null): Promise<ProbeResult>
}

export interface ConnectionCatalogSyncResult {
  record: ConnectionRecord
  /** Null when a current catalog was already saved. */
  probe: ProbeResult | null
  changed: boolean
}

export interface ConnectionCatalogOptions {
  /** Probe and rewrite even when the saved catalog is still current. */
  force?: boolean
}

export async function syncConnectionCatalog(
  record: ConnectionRecord,
  deps: ConnectionCatalogDeps,
  options: ConnectionCatalogOptions = {}
): Promise<ConnectionCatalogSyncResult> {
  if (!options.force && connectionCatalogIsCurrent(record)) {
    return { record, probe: null, changed: false }
  }

  const key = await deps.secrets.read(record.credentialId)
  if (key === null && !isLocalOrigin(record.baseUrl)) {
    return { record, probe: { kind: 'missing-key' }, changed: false }
  }

  const probe = await deps.probe(record, key)
  if (probe.kind !== 'ok') return { record, probe, changed: false }

  const models = normalizeConnectionModels(probe.models)
  // An `ok` probe is non-empty by contract; guard anyway so an odd adapter
  // cannot write an invalid catalog.
  if (models.length === 0) return { record, probe, changed: false }

  // Keep the /v1 alternate the probe proved, exactly like `测试连接`, so the
  // catalog identity and the endpoint later inference uses stay aligned.
  const withEndpoint: ConnectionRecord =
    probe.resolvedBaseUrl !== null && probe.resolvedBaseUrl !== record.resolvedBaseUrl
      ? { ...record, resolvedBaseUrl: probe.resolvedBaseUrl }
      : record
  const updated: ConnectionRecord = {
    ...withEndpoint,
    modelCatalog: {
      models,
      evidence: connectionRecordCatalogEvidence(withEndpoint)
    }
  }
  await deps.writeRecord(updated)
  return { record: updated, probe, changed: true }
}
