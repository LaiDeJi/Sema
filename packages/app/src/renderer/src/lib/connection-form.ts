import {
  findReservedRequestBodyKey,
  headerIssue,
  parseConnectionJsonObject,
  type ConnectionQuirks,
  type ConnectionView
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

export function clearAdvancedDraft(): AdvancedDraft {
  return emptyAdvancedDraft()
}

export function advancedDraftHasData(draft: AdvancedDraft): boolean {
  return (
    draft.headers.some((row) => row.name.trim() !== '' || row.value.trim() !== '') ||
    draft.requestBody.trim() !== '' ||
    draft.providerOptions.trim() !== '' ||
    draft.quirks !== 'default'
  )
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

function stableJson(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b)
  )
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(',')}}`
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
