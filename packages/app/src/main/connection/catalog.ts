import {
  connectionCatalogIsCurrent,
  connectionRecordCatalogEvidence,
  isLocalOrigin,
  normalizeConnectionModels,
  sanitizeEndpointEfforts,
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

/**
 * The record a save-after-probe cache write (`connection:cacheModels`)
 * commits: the probed models under the record's own evidence, with any
 * efforts that same probe reported sanitized to those models. A probe that
 * reported none replaces an older map with none. Null when no model survives
 * normalization. The caller owns the endpoint/credential freshness guards;
 * this is the persistence half they share with `syncConnectionCatalog`.
 */
export function catalogRecordWithModels(
  record: ConnectionRecord,
  models: readonly string[],
  efforts?: unknown
): ConnectionRecord | null {
  const normalized = normalizeConnectionModels(models)
  if (normalized.length === 0) return null
  const sanitized = sanitizeEndpointEfforts(efforts, normalized)
  return {
    ...record,
    modelCatalog: {
      models: normalized,
      ...(Object.keys(sanitized).length > 0 ? { efforts: sanitized } : {}),
      evidence: connectionRecordCatalogEvidence(record)
    }
  }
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
  // A fresh probe wins for efforts too: entries it explicitly reported are
  // stored (bounded, restricted to the models it returned); its silence
  // replaces any older reported map with none.
  const efforts = sanitizeEndpointEfforts(probe.efforts, models)
  const updated: ConnectionRecord = {
    ...withEndpoint,
    modelCatalog: {
      models,
      ...(Object.keys(efforts).length > 0 ? { efforts } : {}),
      evidence: connectionRecordCatalogEvidence(withEndpoint)
    }
  }
  await deps.writeRecord(updated)
  return { record: updated, probe, changed: true }
}
