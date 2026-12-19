import type { TFunction } from 'i18next'
import {
  effortFitsModel,
  findReservedRequestBodyKey,
  headerIssue,
  parseConnectionJsonObject,
  reasoningEffortOf,
  stableJson,
  type ConnectionQuirks,
  type ConnectionView,
  type ModelEffortResolutionContext,
  type ProbeResult,
  type ReasoningEffort
} from '@sema/shared'

/**
 * The advanced disclosure's draft shape. It stays in the renderer as text and
 * rows; main only ever receives the parsed, validated record fields.
 */
export interface AdvancedHeaderRow {
  id: string
  name: string
  value: string
}

export interface AdvancedDraft {
  headers: AdvancedHeaderRow[]
  requestBody: string
  providerOptions: string
  quirks: ConnectionQuirks
}

export interface AdvancedPayload {
  headers?: Record<string, string>
  requestBody?: Record<string, unknown>
  providerOptions?: Record<string, unknown>
  quirks?: ConnectionQuirks
}

export type AdvancedDraftError =
  | {
      field: 'headers'
      index: number
      kind: 'name' | 'value' | 'duplicate' | 'protected'
      name: string
    }
  | { field: 'requestBody' | 'providerOptions'; kind: 'json' }
  | { field: 'requestBody'; kind: 'reserved'; key: string }

export type AdvancedParseResult =
  { ok: true; value: AdvancedPayload } | { ok: false; error: AdvancedDraftError }

type AdvancedSource = Pick<ConnectionView, 'headers' | 'requestBody' | 'providerOptions' | 'quirks'>

let headerSequence = 0

export function newHeaderRow(name = '', value = ''): AdvancedHeaderRow {
  headerSequence += 1
  return { id: `header-${headerSequence}`, name, value }
}

export function emptyAdvancedDraft(): AdvancedDraft {
  return { headers: [], requestBody: '', providerOptions: '', quirks: 'default' }
}

export function advancedDraftFromConnection(connection: AdvancedSource | null): AdvancedDraft {
  if (!connection) return emptyAdvancedDraft()
  return {
    headers: Object.entries(connection.headers ?? {}).map(([name, value]) =>
      newHeaderRow(name, value)
    ),
    requestBody: connection.requestBody ? JSON.stringify(connection.requestBody, null, 2) : '',
    providerOptions: connection.providerOptions
      ? JSON.stringify(connection.providerOptions, null, 2)
      : '',
    quirks: connection.quirks ?? 'default'
  }
}

export function advancedDraftHasData(draft: AdvancedDraft): boolean {
  return (
    draft.headers.some((row) => row.name.trim() !== '' || row.value.trim() !== '') ||
    draft.requestBody.trim() !== '' ||
    draft.providerOptions.trim() !== '' ||
    draft.quirks !== 'default'
  )
}

/**
 * The effort selected by the first-class picker: the `reasoningEffort` entry of
 * the advanced provider-options JSON. Invalid JSON is owned by the advanced
 * field, which renders its own error; the picker is disabled in that state.
 */
export function draftReasoningEffort(draft: AdvancedDraft): ReasoningEffort | undefined {
  const parsed = parseConnectionJsonObject(draft.providerOptions)
  if (!parsed.ok || !parsed.value) return undefined
  return reasoningEffortOf(parsed.value)
}

/** Writes (or clears) the effort entry without disturbing other options. */
export function withReasoningEffort(
  draft: AdvancedDraft,
  effort: ReasoningEffort | undefined
): AdvancedDraft {
  const parsed = parseConnectionJsonObject(draft.providerOptions)
  if (!parsed.ok) return draft
  const options = { ...(parsed.value ?? {}) }
  if (effort === undefined) delete options.reasoningEffort
  else options.reasoningEffort = effort
  const text = Object.keys(options).length > 0 ? JSON.stringify(options, null, 2) : ''
  return text === draft.providerOptions ? draft : { ...draft, providerOptions: text }
}

/**
 * A model switch drops an effort the new model does not declare, judged with
 * the connection context (endpoint-reported efforts and the provider derived
 * from the draft's base URL). Unknown models keep any provider-defined id,
 * since their capabilities are not known.
 */
export function normalizeDraftEffortForModel(
  draft: AdvancedDraft,
  modelId: string,
  context?: ModelEffortResolutionContext
): AdvancedDraft {
  // A hand-written `default` sentinel is the provider default, not an offer;
  // clear it instead of preserving it verbatim.
  const rawParsed = parseConnectionJsonObject(draft.providerOptions)
  if (rawParsed.ok && rawParsed.value) {
    const raw = rawParsed.value['reasoningEffort']
    if (typeof raw === 'string' && raw.trim().toLowerCase() === 'default') {
      return withReasoningEffort(draft, undefined)
    }
  }
  const effort = draftReasoningEffort(draft)
  if (effort === undefined || effortFitsModel(effort, modelId, context)) return draft
  return withReasoningEffort(draft, undefined)
}

/** Header rows become a record; a fully empty row is absent. */
export function parseAdvancedDraft(draft: AdvancedDraft): AdvancedParseResult {
  const headers: Record<string, string> = {}
  const seen = new Set<string>()

  for (const [index, row] of draft.headers.entries()) {
    const name = row.name.trim()
    if (name === '' && row.value.trim() === '') continue
    const issue = headerIssue(name, row.value, seen)
    if (issue) {
      return {
        ok: false,
        error: { field: 'headers', index, kind: issue.kind, name: issue.name }
      }
    }
    headers[name] = row.value
    seen.add(name.toLowerCase())
  }

  const requestBody = parseConnectionJsonObject(draft.requestBody)
  if (!requestBody.ok) {
    return { ok: false, error: { field: 'requestBody', kind: 'json' } }
  }
  if (requestBody.value) {
    const key = findReservedRequestBodyKey(requestBody.value)
    if (key) {
      return { ok: false, error: { field: 'requestBody', kind: 'reserved', key } }
    }
  }

  const providerOptions = parseConnectionJsonObject(draft.providerOptions)
  if (!providerOptions.ok) {
    return { ok: false, error: { field: 'providerOptions', kind: 'json' } }
  }

  return {
    ok: true,
    value: {
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(requestBody.value !== undefined ? { requestBody: requestBody.value } : {}),
      ...(providerOptions.value !== undefined ? { providerOptions: providerOptions.value } : {}),
      ...(draft.quirks !== 'default' ? { quirks: draft.quirks } : {})
    }
  }
}

function payloadFromConnection(connection: AdvancedSource): AdvancedPayload {
  return {
    ...(connection.headers && Object.keys(connection.headers).length > 0
      ? { headers: connection.headers }
      : {}),
    ...(connection.requestBody && Object.keys(connection.requestBody).length > 0
      ? { requestBody: connection.requestBody }
      : {}),
    ...(connection.providerOptions && Object.keys(connection.providerOptions).length > 0
      ? { providerOptions: connection.providerOptions }
      : {}),
    ...(connection.quirks && connection.quirks !== 'default' ? { quirks: connection.quirks } : {})
  }
}

/**
 * One probe result's copy. `field` names the inline field that already carries
 * the invalid URL or missing key, so a form can avoid a duplicate line.
 */
export interface ProbeCopy {
  text: string
  tone: 'info' | 'error'
  field: 'url' | 'key' | null
}

export function probeCopy(probe: ProbeResult, t: TFunction): ProbeCopy {
  switch (probe.kind) {
    case 'ok':
      return {
        text: t('connection.modelsVerified', { count: probe.models.length }),
        tone: 'info',
        field: null
      }
    case 'empty':
      return { text: t('connection.errorEmpty'), tone: 'info', field: null }
    case 'auth':
      return {
        text: t('connection.errorAuth', { status: probe.status }),
        tone: 'error',
        field: null
      }
    case 'not-found':
      return { text: t('connection.errorNotFound'), tone: 'error', field: null }
    case 'unreachable':
      return { text: t('connection.errorUnreachable'), tone: 'error', field: null }
    case 'timeout':
      return { text: t('connection.errorTimeout'), tone: 'error', field: null }
    case 'http':
      return {
        text: t('connection.errorHttp', { status: probe.status }),
        tone: 'error',
        field: null
      }
    case 'invalid-url':
      return { text: t('connection.errorUrlScheme'), tone: 'error', field: 'url' }
    case 'missing-key':
      return { text: t('connection.errorKey'), tone: 'error', field: 'key' }
  }
}

/**
 * Dirty means the parsed draft differs from the saved advanced fields. A
 * formatting-only edit is not a change; invalid text always counts as dirty.
 */
export function advancedDraftMatchesConnection(
  draft: AdvancedDraft,
  connection: AdvancedSource | null
): boolean {
  if (!connection) return false
  const parsed = parseAdvancedDraft(draft)
  if (!parsed.ok) return false
  return stableJson(parsed.value) === stableJson(payloadFromConnection(connection))
}

function payloadWithoutReasoningEffort(payload: AdvancedPayload): AdvancedPayload {
  if (!payload.providerOptions || !('reasoningEffort' in payload.providerOptions)) return payload
  const result: AdvancedPayload = { ...payload }
  const options = { ...payload.providerOptions }
  delete options['reasoningEffort']
  if (Object.keys(options).length > 0) result.providerOptions = options
  else delete result.providerOptions
  return result
}

/**
 * Like `advancedDraftMatchesConnection`, but a divergence only in the picker
 * effort does not count. Picking or clearing an effort must not invalidate
 * the saved catalog's endpoint efforts for display: they are keyed by model
 * and still describe this endpoint, even though the draft's providerOptions
 * no longer match the saved record verbatim.
 */
export function advancedDraftMatchesConnectionExceptEffort(
  draft: AdvancedDraft,
  connection: AdvancedSource | null
): boolean {
  if (!connection) return false
  const parsed = parseAdvancedDraft(draft)
  if (!parsed.ok) return false
  return (
    stableJson(payloadWithoutReasoningEffort(parsed.value)) ===
    stableJson(payloadWithoutReasoningEffort(payloadFromConnection(connection)))
  )
}
