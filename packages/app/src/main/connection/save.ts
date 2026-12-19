import { createHash } from 'node:crypto'
import {
  connectionRecordCatalogEvidence,
  isLocalOrigin,
  normalizeBaseUrl,
  normalizeConnectionModels,
  originOf,
  sanitizeEndpointEfforts,
  stableJson,
  validateConnectionAdvanced,
  type ConnectionDraft,
  type ConnectionRecord
} from '@sema/shared'

export interface SecretStore {
  isAvailable(): Promise<boolean>
  read(credentialId: string): Promise<string | null>
  write(credentialId: string, secret: string): Promise<void>
  remove(credentialId: string): Promise<void>
}

/** What a successful `/models` probe proved about this exact endpoint and key. */
export interface ProbeEvidence {
  baseUrl: string
  keyFingerprint: string | null
  /** Canonical extra headers the probe sent; a different set is not evidence. */
  headersFingerprint: string
  resolvedBaseUrl: string | null
  modelCount: number
}

export interface ConnectionSaveDeps {
  loadRecord(): Promise<ConnectionRecord | null>
  writeRecord(record: ConnectionRecord): Promise<void>
  secrets: SecretStore
  newCredentialId(): string
  /** A fresh non-secret generation token; defaults to the id generator. */
  newCredentialVersion?(): string
  now(): string
  probeEvidence(baseUrl: string): ProbeEvidence | null
}

export type ConnectionSaveErrorCode =
  'invalid-url' | 'missing-key' | 'key-unavailable' | 'name' | 'model' | 'advanced'

export class ConnectionSaveError extends Error {
  constructor(
    readonly code: ConnectionSaveErrorCode,
    readonly field: 'baseUrl' | 'apiKey' | 'name' | 'model' | 'headers' | 'requestBody'
  ) {
    super(code)
    this.name = 'ConnectionSaveError'
  }
}

export function fingerprintSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}

/** Header names are case-insensitive, so the fingerprint is lower-cased. */
export function fingerprintHeaders(headers?: Record<string, string>): string {
  const canonical = Object.entries(headers ?? {})
    .map(([name, value]) => [name.toLowerCase(), value] as const)
    .sort(([left], [right]) => left.localeCompare(right))
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

function advancedFieldsEqual(existing: ConnectionRecord, draft: ConnectionDraft): boolean {
  return (
    stableJson(existing.headers) === stableJson(draft.headers) &&
    stableJson(existing.requestBody) === stableJson(draft.requestBody) &&
    stableJson(existing.providerOptions) === stableJson(draft.providerOptions) &&
    stableJson(existing.quirks) === stableJson(draft.quirks)
  )
}

/**
 * Commits the one connection record and its origin-scoped credential.
 *
 * Cross-origin changes write the new secret under a new id, commit the record,
 * then delete the old secret. If the commit fails, the new secret is removed
 * and the old record/key stay. Same-origin rotation keeps the credential id.
 */
export async function saveConnection(
  draft: ConnectionDraft,
  deps: ConnectionSaveDeps
): Promise<ConnectionRecord> {
  const normalized = normalizeBaseUrl(draft.baseUrl)
  if (!normalized.ok) throw new ConnectionSaveError('invalid-url', 'baseUrl')

  const name = draft.name.trim()
  if (!name || name.length > 24) throw new ConnectionSaveError('name', 'name')

  const modelId = draft.modelId.trim()
  if (!modelId) throw new ConnectionSaveError('model', 'model')

  const advancedIssue = validateConnectionAdvanced(draft)
  if (advancedIssue) {
    throw new ConnectionSaveError(
      'advanced',
      advancedIssue.field === 'headers' ? 'headers' : 'requestBody'
    )
  }

  const baseUrl = normalized.baseUrl
  const origin = originOf(baseUrl)
  if (!origin) throw new ConnectionSaveError('invalid-url', 'baseUrl')

  const existing = await deps.loadRecord()
  const sameOrigin = existing !== null && originOf(existing.baseUrl) === origin
  const pooledSecret = sameOrigin ? await deps.secrets.read(existing.credentialId) : null
  const typedKey = draft.apiKey?.trim() || null
  const remote = !isLocalOrigin(baseUrl)

  if (typedKey && !(await deps.secrets.isAvailable())) {
    throw new ConnectionSaveError('key-unavailable', 'apiKey')
  }
  if (remote && !typedKey && !pooledSecret) {
    throw new ConnectionSaveError('missing-key', 'apiKey')
  }

  const credentialId = sameOrigin ? existing.credentialId : deps.newCredentialId()
  const effectiveKey = typedKey ?? pooledSecret
  const keyFingerprint = effectiveKey ? fingerprintSecret(effectiveKey) : null

  const baseUnchanged = existing?.baseUrl === baseUrl
  const modelUnchanged = existing?.modelId === modelId
  const keyChanged = typedKey !== null && typedKey !== pooledSecret
  // The version is the cache's credential identity: it changes exactly when a
  // new secret is written, and never stores key-derived data in the plaintext
  // record. A legacy record without one gets a fresh generation on next save.
  const credentialVersion =
    existing !== null && sameOrigin && !keyChanged && existing.credentialVersion !== undefined
      ? existing.credentialVersion
      : (deps.newCredentialVersion ?? deps.newCredentialId)()
  const onlyNameChanged =
    existing !== null &&
    baseUnchanged &&
    modelUnchanged &&
    !keyChanged &&
    advancedFieldsEqual(existing, draft)

  const evidence = deps.probeEvidence(baseUrl)
  // A probe with different extra headers, or one made before a request-body,
  // provider-options, or quirk change, is not evidence for this save. The
  // model may be chosen after a probe, so it is deliberately not part of the
  // match; an instant save without a probe has no evidence and stays unverified.
  const nonHeaderAdvancedUnchanged =
    existing === null ||
    (stableJson(existing.requestBody) === stableJson(draft.requestBody) &&
      stableJson(existing.providerOptions) === stableJson(draft.providerOptions) &&
      stableJson(existing.quirks) === stableJson(draft.quirks))
  const evidenceMatches =
    evidence !== null &&
    evidence.modelCount > 0 &&
    evidence.keyFingerprint === keyFingerprint &&
    evidence.headersFingerprint === fingerprintHeaders(draft.headers) &&
    nonHeaderAdvancedUnchanged

  const verifiedAt = onlyNameChanged ? existing.verifiedAt : evidenceMatches ? deps.now() : null

  let resolvedBaseUrl = baseUnchanged ? existing.resolvedBaseUrl : null
  if (!onlyNameChanged && evidenceMatches) resolvedBaseUrl = evidence.resolvedBaseUrl

  const recordWithoutCatalog: Omit<ConnectionRecord, 'modelCatalog'> = {
    name,
    baseUrl,
    resolvedBaseUrl,
    modelId,
    credentialId,
    credentialVersion,
    verifiedAt,
    ...(draft.headers !== undefined ? { headers: draft.headers } : {}),
    ...(draft.requestBody !== undefined ? { requestBody: draft.requestBody } : {}),
    ...(draft.providerOptions !== undefined ? { providerOptions: draft.providerOptions } : {}),
    ...(draft.quirks !== undefined ? { quirks: draft.quirks } : {})
  }
  const catalogEvidence = connectionRecordCatalogEvidence(recordWithoutCatalog)
  const fetchedModels = draft.models ? normalizeConnectionModels(draft.models) : []
  // Efforts ride with the fresh probe that reported them: they are stored
  // only beside that probe's models, sanitized to those models. A save
  // without a fresh probe keeps the cached map only inside a catalog whose
  // evidence still matches, exactly like the model list.
  const fetchedEfforts = sanitizeEndpointEfforts(draft.modelEfforts, fetchedModels)
  // A fresh probe for this save wins; otherwise an already-cached list survives
  // only while every cache-identity field is unchanged.
  const modelCatalog =
    fetchedModels.length > 0
      ? {
          models: fetchedModels,
          ...(Object.keys(fetchedEfforts).length > 0 ? { efforts: fetchedEfforts } : {}),
          evidence: catalogEvidence
        }
      : existing?.modelCatalog?.evidence === catalogEvidence
        ? existing.modelCatalog
        : undefined
  const record: ConnectionRecord = {
    ...recordWithoutCatalog,
    ...(modelCatalog !== undefined ? { modelCatalog } : {})
  }

  if (sameOrigin && existing) {
    if (typedKey) {
      await deps.secrets.write(credentialId, typedKey)
      try {
        await deps.writeRecord(record)
      } catch (error) {
        try {
          if (pooledSecret) await deps.secrets.write(credentialId, pooledSecret)
          else await deps.secrets.remove(credentialId)
        } catch {
          // A failed restore must not leave the new secret in place of the old
          // record's key; drop it so the state reads as a missing key.
          try {
            await deps.secrets.remove(credentialId)
          } catch {
            // Keep the original commit error; the keychain is secondary.
          }
        }
        throw error
      }
    } else {
      await deps.writeRecord(record)
    }
    return record
  }

  if (typedKey) await deps.secrets.write(credentialId, typedKey)

  try {
    await deps.writeRecord(record)
  } catch (error) {
    if (typedKey) {
      try {
        await deps.secrets.remove(credentialId)
      } catch {
        // Keep the original commit error; the keychain failure is secondary.
      }
    }
    throw error
  }

  if (existing && existing.credentialId !== credentialId) {
    try {
      await deps.secrets.remove(existing.credentialId)
    } catch {
      // The record already points at the new credential; a stale secret is inert.
    }
  }

  return record
}
