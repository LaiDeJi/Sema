import { z } from 'zod'
import { stableJson } from './json'
import {
  ENDPOINT_EFFORT_MAX_ID_LENGTH,
  ENDPOINT_EFFORT_MAX_MODELS,
  ENDPOINT_EFFORT_MAX_MODEL_ID_LENGTH,
  ENDPOINT_EFFORT_MAX_PER_MODEL,
  sanitizeEndpointEfforts
} from './model-efforts'

/**
 * The one app-level model connection. Secrets are never part of this record:
 * the key lives in Electron safeStorage under `connection:<credentialId>`.
 */
export const CONNECTION_SCHEMA_VERSION = 1

export const ConnectionQuirksSchema = z.enum(['default', 'json-object', 'no-response-format'])
export type ConnectionQuirks = z.infer<typeof ConnectionQuirksSchema>

export const ConnectionNameSchema = z.string().trim().min(1).max(24)

const HttpUrlSchema = z.url({ protocol: /^https?$/ })

/** Request-body keys the app owns; extra fields may never take them. */
export const RESERVED_REQUEST_BODY_KEYS = [
  'model',
  'messages',
  'stream',
  'response_format',
  'tools',
  'tool_choice'
] as const

/**
 * Auth and transport headers the app owns. The key has exactly one home — the
 * API-key field — and the adapter sets content type and length itself.
 */
export const PROTECTED_HEADER_NAMES = [
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'content-type',
  'content-length',
  'host'
] as const

const HTTP_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
const PROTECTED_HEADERS = new Set<string>(PROTECTED_HEADER_NAMES)
const RESERVED_BODY_KEYS = new Set<string>(RESERVED_REQUEST_BODY_KEYS)

export type ConnectionHeaderIssue = {
  kind: 'name' | 'value' | 'duplicate' | 'protected'
  name: string
}

/**
 * One header row's problem, if any. `seen` holds lower-cased names already
 * accepted, so duplicates are rejected case-insensitively. Empty values are
 * legal; an empty row is dropped by the editor instead.
 */
export function headerIssue(
  name: string,
  value: string,
  seen?: ReadonlySet<string>
): ConnectionHeaderIssue | null {
  if (!HTTP_TOKEN.test(name)) return { kind: 'name', name }
  if (/[\r\n]/u.test(value)) return { kind: 'value', name }
  const lower = name.toLowerCase()
  if (PROTECTED_HEADERS.has(lower)) return { kind: 'protected', name }
  if (seen?.has(lower)) return { kind: 'duplicate', name }
  return null
}

/** Validates a stored/probe header map; reports the first bad entry. */
export function validateConnectionHeaders(
  headers: Readonly<Record<string, string>>
): ConnectionHeaderIssue | null {
  const seen = new Set<string>()
  for (const [name, value] of Object.entries(headers)) {
    const issue = headerIssue(name, value, seen)
    if (issue) return issue
    seen.add(name.toLowerCase())
  }
  return null
}

export type ParsedConnectionJson =
  { ok: true; value: Record<string, unknown> | undefined } | { ok: false }

/**
 * A JSON-object field: blank is absent, and arrays, null, and scalars are not
 * objects. The raw text is a draft concern; the record stores the parsed value.
 */
export function parseConnectionJsonObject(text: string): ParsedConnectionJson {
  if (text.trim() === '') return { ok: true, value: undefined }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false }
  return { ok: true, value: parsed as Record<string, unknown> }
}

/** The first reserved request-body key, in the object's own order. */
export function findReservedRequestBodyKey(body: Readonly<Record<string, unknown>>): string | null {
  for (const key of Object.keys(body)) {
    if (RESERVED_BODY_KEYS.has(key)) return key
  }
  return null
}

export type ConnectionAdvancedIssue =
  | ({ field: 'headers' } & ConnectionHeaderIssue)
  | { field: 'requestBody'; kind: 'reserved'; key: string }

/** Main's last line of defense; the form focuses the same field first. */
export function validateConnectionAdvanced(fields: {
  headers?: Readonly<Record<string, string>>
  requestBody?: Readonly<Record<string, unknown>>
}): ConnectionAdvancedIssue | null {
  if (fields.headers) {
    const issue = validateConnectionHeaders(fields.headers)
    if (issue) return { field: 'headers', ...issue }
  }
  if (fields.requestBody) {
    const key = findReservedRequestBodyKey(fields.requestBody)
    if (key) return { field: 'requestBody', kind: 'reserved', key }
  }
  return null
}

/** `已设置` only when at least one advanced field carries real data. */
export function hasAdvancedConnectionData(fields: {
  headers?: Readonly<Record<string, string>>
  requestBody?: Readonly<Record<string, unknown>>
  providerOptions?: Readonly<Record<string, unknown>>
  quirks?: ConnectionQuirks
}): boolean {
  return Boolean(
    (fields.headers && Object.keys(fields.headers).length > 0) ||
    (fields.requestBody && Object.keys(fields.requestBody).length > 0) ||
    (fields.providerOptions && Object.keys(fields.providerOptions).length > 0) ||
    (fields.quirks !== undefined && fields.quirks !== 'default')
  )
}

const HeadersSchema = z.record(z.string(), z.string()).superRefine((headers, ctx) => {
  const issue = validateConnectionHeaders(headers)
  if (!issue) return
  ctx.addIssue({
    code: 'custom',
    message: `invalid header (${issue.kind}): ${issue.name}`
  })
})

const AdvancedFieldsShape = {
  /** Extra request headers, sent on the `/models` probe and inference. */
  headers: HeadersSchema.optional(),
  /** Extra inference request body fields, as data. */
  requestBody: z.record(z.string(), z.unknown()).optional(),
  /** Provider-specific options passed through the adapter. */
  providerOptions: z.record(z.string(), z.unknown()).optional(),
  /** Compatibility escape hatch handled by code in src/main. */
  quirks: ConnectionQuirksSchema.optional()
}

function refineAdvanced(
  value: { headers?: Record<string, string>; requestBody?: Record<string, unknown> },
  ctx: z.RefinementCtx
): void {
  const issue = validateConnectionAdvanced(value)
  if (!issue) return
  ctx.addIssue({
    code: 'custom',
    message:
      issue.field === 'headers'
        ? `invalid header (${issue.kind}): ${issue.name}`
        : `reserved request body key: ${issue.key}`
  })
}

/**
 * Endpoint-reported effort ids keyed by model id, as a `/models` probe stated
 * them. Bounded so a hostile or chatty endpoint cannot bloat
 * `connections.json`; writers sanitize with `sanitizeEndpointEfforts`
 * (`model-efforts.ts`) before this schema ever sees the map.
 */
export const EndpointEffortsSchema = z
  .record(
    z.string().trim().min(1).max(ENDPOINT_EFFORT_MAX_MODEL_ID_LENGTH),
    z
      .array(z.string().trim().min(1).max(ENDPOINT_EFFORT_MAX_ID_LENGTH))
      .max(ENDPOINT_EFFORT_MAX_PER_MODEL)
  )
  .superRefine((efforts, ctx) => {
    if (Object.keys(efforts).length > ENDPOINT_EFFORT_MAX_MODELS) {
      ctx.addIssue({ code: 'custom', message: 'too many endpoint effort entries' })
    }
  })
export type EndpointEfforts = z.infer<typeof EndpointEffortsSchema>

const ConnectionRecordBase = z.object({
  name: ConnectionNameSchema,
  baseUrl: HttpUrlSchema,
  /** The endpoint that actually answered the probe, e.g. the `/v1` alternate. */
  resolvedBaseUrl: HttpUrlSchema.nullable(),
  modelId: z.string().min(1),
  /** Generated by main, never from the URL and never supplied by the renderer. */
  credentialId: z.string().min(1),
  /**
   * A non-secret generation token changed whenever the credential's secret is
   * written. It lets a stale probe for the previous key be rejected without
   * storing any key-derived material in the plaintext file.
   */
  credentialVersion: z.string().min(1).optional(),
  verifiedAt: z.iso.datetime().nullable(),
  /**
   * The last non-empty `/models` result for this exact endpoint, key, and
   * advanced configuration. It is display data only; the API key stays in
   * safeStorage. `evidence` is recomputed on read, so a changed endpoint,
   * credential, header, body, provider option, or quirk drops the list.
   */
  modelCatalog: z
    .object({
      models: z.array(z.string().trim().min(1)).min(1).max(1000),
      /**
       * Efforts the same probe explicitly reported for some of these models.
       * Absent on records saved before the field existed, and absent when a
       * probe reported none — both read as "unknown" (ADR-0009).
       */
      efforts: EndpointEffortsSchema.optional(),
      evidence: z.string().min(1)
    })
    .optional(),
  ...AdvancedFieldsShape
})

export const ConnectionRecordSchema = ConnectionRecordBase.superRefine(refineAdvanced)
export type ConnectionRecord = z.infer<typeof ConnectionRecordSchema>

/** The renderer's save payload: a write-only key, no lifecycle fields. */
export const ConnectionDraftSchema = z
  .object({
    name: ConnectionNameSchema,
    baseUrl: HttpUrlSchema,
    modelId: z.string().min(1),
    apiKey: z.string().min(1).optional(),
    /**
     * A fresh `/models` result for this exact draft. Main stores it only after
     * recomputing the evidence for the committed record and key.
     */
    models: z.array(z.string().trim().min(1)).max(1000).optional(),
    /**
     * Efforts a fresh `/models` probe for this exact draft reported. Main
     * stores them with `models` only, under the same recomputed evidence.
     */
    modelEfforts: EndpointEffortsSchema.optional(),
    ...AdvancedFieldsShape
  })
  .superRefine(refineAdvanced)
export type ConnectionDraft = z.infer<typeof ConnectionDraftSchema>

/** What the renderer may see: no credential id and no key; the non-secret
 * generation token stays, and `modelCatalog` is already validated. */
export const ConnectionViewSchema = ConnectionRecordBase.omit({
  credentialId: true,
  modelCatalog: true
}).extend({
  verified: z.boolean(),
  requiresKey: z.boolean(),
  hasKey: z.boolean(),
  /** Validated against the current record; absent means refetch. */
  modelCatalog: z
    .object({
      models: z.array(z.string().trim().min(1)).min(1).max(1000),
      efforts: EndpointEffortsSchema.optional()
    })
    .optional()
})
export type ConnectionView = z.infer<typeof ConnectionViewSchema>

/** userData/connections.json holds exactly one record. */
export const ConnectionFileSchema = z.object({
  schemaVersion: z.literal(CONNECTION_SCHEMA_VERSION),
  connection: ConnectionRecordSchema.nullable()
})
export type ConnectionFile = z.infer<typeof ConnectionFileSchema>

const FILE_KEYS = new Set(['schemaVersion', 'connection'])
const RECORD_KEYS = new Set(Object.keys(ConnectionRecordBase.shape))

/**
 * Drops unknown keys instead of failing the load, and records one warning per
 * dropped key. Advanced data is open by contract, so its nested keys stay.
 * A malformed `modelCatalog.efforts` map is sanitized to the persisted bounds
 * (or dropped when nothing valid remains) with a warning, for the same reason.
 */
export function sanitizeConnectionFile(raw: unknown): {
  value: unknown
  warnings: string[]
} {
  const warnings: string[] = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { value: raw, warnings }
  }

  const source = raw as Record<string, unknown>
  const value: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(source)) {
    if (FILE_KEYS.has(key)) value[key] = entry
    else warnings.push(`connections.json: dropped unknown key "${key}"`)
  }

  if (
    value.connection &&
    typeof value.connection === 'object' &&
    !Array.isArray(value.connection)
  ) {
    const connection = value.connection as Record<string, unknown>
    const cleaned: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(connection)) {
      if (RECORD_KEYS.has(key)) cleaned[key] = entry
      else warnings.push(`connections.json: dropped unknown key "connection.${key}"`)
    }
    // A malformed or over-bound efforts map (hand edit, or a writer that
    // predates a bound) drops just that map — the catalog's models and the
    // connection itself stay loadable instead of failing the whole file.
    const catalog = cleaned['modelCatalog']
    if (catalog && typeof catalog === 'object' && !Array.isArray(catalog)) {
      const cleanedCatalog: Record<string, unknown> = {
        ...(catalog as Record<string, unknown>)
      }
      if ('efforts' in cleanedCatalog) {
        const original = cleanedCatalog['efforts']
        const allowedModels = Array.isArray(cleanedCatalog['models'])
          ? cleanedCatalog['models'].filter((model): model is string => typeof model === 'string')
          : undefined
        const sanitized = sanitizeEndpointEfforts(original, allowedModels)
        if (Object.keys(sanitized).length > 0) {
          cleanedCatalog['efforts'] = sanitized
          if (stableJson(sanitized) !== stableJson(original)) {
            warnings.push('connections.json: sanitized malformed "connection.modelCatalog.efforts"')
          }
        } else {
          delete cleanedCatalog['efforts']
          const hadEntries =
            Boolean(original) &&
            typeof original === 'object' &&
            !Array.isArray(original) &&
            Object.keys(original as Record<string, unknown>).length > 0
          if (hadEntries) {
            warnings.push('connections.json: dropped malformed "connection.modelCatalog.efforts"')
          }
        }
      }
      cleaned['modelCatalog'] = cleanedCatalog
    }
    value.connection = cleaned
  }

  return { value, warnings }
}

export type NormalizedBaseUrl =
  { ok: true; baseUrl: string } | { ok: false; kind: 'scheme' | 'path' }

/**
 * Trim, strip trailing slashes, accept http/https only, and reject URLs that
 * already point at an endpoint instead of the service root.
 */
export function normalizeBaseUrl(raw: string): NormalizedBaseUrl {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return { ok: false, kind: 'scheme' }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return { ok: false, kind: 'scheme' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, kind: 'scheme' }
  }

  const path = url.pathname.replace(/\/+$/, '')
  if (/\/(models|chat\/completions)$/i.test(path)) return { ok: false, kind: 'path' }

  return { ok: true, baseUrl: `${url.protocol}//${url.host}${path}${url.search}` }
}

/**
 * Credential scope: scheme + host + port, with default ports normalized by the
 * URL parser. Two URLs with the same origin share one credential.
 */
export function originOf(raw: string): string | null {
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return `${url.protocol}//${url.host}`
  } catch {
    return null
  }
}

/** Hosts that may run without an API key. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1'])

export function isLocalOrigin(raw: string): boolean {
  try {
    const hostname = new URL(raw.trim()).hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return LOCAL_HOSTS.has(hostname)
  } catch {
    return false
  }
}

export type ConnectionKeyState = 'none' | 'saved' | 'changed'

/**
 * Derived key state for a draft: the saved key belongs to the saved origin.
 * Editing within that origin keeps it; moving to another origin clears it.
 */
export function connectionKeyState(
  draftBaseUrl: string,
  saved: Pick<ConnectionRecord, 'baseUrl'> | null
): ConnectionKeyState {
  if (!saved) return 'none'
  const draftOrigin = originOf(draftBaseUrl)
  const savedOrigin = originOf(saved.baseUrl)
  if (!draftOrigin || !savedOrigin) return 'none'
  return draftOrigin === savedOrigin ? 'saved' : 'changed'
}

/** Trim, drop empties, and de-duplicate a fetched catalog. */
export function normalizeConnectionModels(models: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const model of models) {
    const trimmed = model.trim()
    if (trimmed.length === 0 || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

/** Everything that makes a fetched model list valid for one connection. */
export interface ConnectionCatalogEvidenceInput {
  baseUrl: string
  resolvedBaseUrl: string | null
  credentialId: string
  /** The non-secret generation token that changes with the stored secret. */
  credentialVersion: string | null
  headers?: Readonly<Record<string, string>>
  requestBody?: Readonly<Record<string, unknown>>
  providerOptions?: Readonly<Record<string, unknown>>
  quirks?: ConnectionQuirks
}

/** The endpoint half of a connection identity; shared by both model pickers. */
export function connectionEndpointFields(source: {
  baseUrl: string
  resolvedBaseUrl: string | null
  headers?: Readonly<Record<string, string>>
  requestBody?: Readonly<Record<string, unknown>>
  providerOptions?: Readonly<Record<string, unknown>>
  quirks?: ConnectionQuirks
}): Record<string, unknown> {
  return {
    baseUrl: source.baseUrl,
    resolvedBaseUrl: source.resolvedBaseUrl,
    headers: source.headers ?? null,
    requestBody: source.requestBody ?? null,
    providerOptions: source.providerOptions ?? null,
    quirks: source.quirks ?? null
  }
}

/** A stable key for "this same endpoint with these request settings". */
export function connectionEndpointIdentity(source: {
  baseUrl: string
  resolvedBaseUrl: string | null
  headers?: Readonly<Record<string, string>>
  requestBody?: Readonly<Record<string, unknown>>
  providerOptions?: Readonly<Record<string, unknown>>
  quirks?: ConnectionQuirks
}): string {
  return stableJson(connectionEndpointFields(source))
}

/**
 * The cache identity of a connection. It contains no secret: the key enters
 * only as a one-way fingerprint computed in main. Name, model id, and the
 * verification stamp are deliberately absent — changing any of them does not
 * change the endpoint's model list.
 */
export function connectionCatalogEvidence(input: ConnectionCatalogEvidenceInput): string {
  const headers =
    input.headers === undefined
      ? null
      : Object.fromEntries(
          Object.entries(input.headers).map(([name, value]) => [name.toLowerCase(), value])
        )
  return stableJson({
    ...connectionEndpointFields({ ...input, headers: headers ?? undefined }),
    credentialId: input.credentialId,
    credentialVersion: input.credentialVersion
  })
}

/** The cache identity of one stored record, including its non-secret token. */
export function connectionRecordCatalogEvidence(record: ConnectionRecord): string {
  return connectionCatalogEvidence({
    baseUrl: record.baseUrl,
    resolvedBaseUrl: record.resolvedBaseUrl,
    credentialId: record.credentialId,
    credentialVersion: record.credentialVersion ?? null,
    ...(record.headers !== undefined ? { headers: record.headers } : {}),
    ...(record.requestBody !== undefined ? { requestBody: record.requestBody } : {}),
    ...(record.providerOptions !== undefined ? { providerOptions: record.providerOptions } : {}),
    ...(record.quirks !== undefined ? { quirks: record.quirks } : {})
  })
}

/** True when the stored catalog still describes this exact connection. */
export function connectionCatalogIsCurrent(record: ConnectionRecord): boolean {
  return (
    record.modelCatalog !== undefined &&
    record.modelCatalog.evidence === connectionRecordCatalogEvidence(record)
  )
}

/** The renderer-safe projection of a stored record. */
export function toConnectionView(record: ConnectionRecord, hasKey: boolean): ConnectionView {
  const catalogCurrent = connectionCatalogIsCurrent(record)
  return {
    name: record.name,
    baseUrl: record.baseUrl,
    resolvedBaseUrl: record.resolvedBaseUrl,
    modelId: record.modelId,
    ...(record.credentialVersion !== undefined
      ? { credentialVersion: record.credentialVersion }
      : {}),
    verifiedAt: record.verifiedAt,
    ...(catalogCurrent && record.modelCatalog
      ? {
          modelCatalog: {
            models: record.modelCatalog.models,
            ...(record.modelCatalog.efforts !== undefined
              ? { efforts: record.modelCatalog.efforts }
              : {})
          }
        }
      : {}),
    ...(record.headers !== undefined ? { headers: record.headers } : {}),
    ...(record.requestBody !== undefined ? { requestBody: record.requestBody } : {}),
    ...(record.providerOptions !== undefined ? { providerOptions: record.providerOptions } : {}),
    ...(record.quirks !== undefined ? { quirks: record.quirks } : {}),
    verified: record.verifiedAt !== null,
    requiresKey: !isLocalOrigin(record.baseUrl),
    hasKey
  }
}

/** `获取模型列表` request: no credential id, no stored-key handle. */
export const ProbeRequestSchema = z.object({
  baseUrl: z.string(),
  apiKey: z.string().min(1).optional(),
  useStoredKey: z.boolean().optional(),
  headers: HeadersSchema.optional()
})
export type ProbeRequest = z.infer<typeof ProbeRequestSchema>

/**
 * The writing footer's save-after-probe: main checks that `baseUrl` is still
 * the saved record's effective endpoint, then stores the non-secret list. A
 * stale probe for another endpoint is a no-op.
 */
export const ConnectionModelsCacheRequestSchema = z.object({
  baseUrl: z.string(),
  credentialVersion: z.string().min(1).optional(),
  models: z.array(z.string().trim().min(1)).min(1).max(1000),
  /** Efforts the same fresh probe reported; stored with the catalog. */
  modelEfforts: EndpointEffortsSchema.optional()
})
export type ConnectionModelsCacheRequest = z.infer<typeof ConnectionModelsCacheRequestSchema>

/**
 * `connection:ensureCatalog` request. Omitted or `force: false` keeps the lazy
 * backfill (probe only when the saved catalog is stale); `force: true` probes
 * and rewrites even when the catalog is current, e.g. a caller refreshing on open.
 */
export const ConnectionCatalogRequestSchema = z.object({
  force: z.boolean().optional()
})
export type ConnectionCatalogRequest = z.infer<typeof ConnectionCatalogRequestSchema>

export type ProbeFailureKind =
  'auth' | 'not-found' | 'unreachable' | 'timeout' | 'invalid-url' | 'missing-key' | 'http'

export type ProbeResult =
  | {
      kind: 'ok'
      models: string[]
      resolvedBaseUrl: string | null
      /**
       * Efforts this response explicitly reported per model. Absent when the
       * endpoint stated none — never inferred from a boolean flag.
       */
      efforts?: EndpointEfforts
    }
  | { kind: 'empty'; resolvedBaseUrl: string | null }
  | { kind: 'auth'; status: number }
  | { kind: 'not-found'; status: number }
  | { kind: 'unreachable' }
  | { kind: 'timeout' }
  | { kind: 'invalid-url'; reason: 'scheme' | 'path' }
  | { kind: 'missing-key' }
  | { kind: 'http'; status: number }
