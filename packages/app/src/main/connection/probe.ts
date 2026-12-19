import { randomUUID } from 'node:crypto'
import {
  endpointEffortsFromEntries,
  isLocalOrigin,
  normalizeBaseUrl,
  presetRequiredHeaders,
  type ProbeRequest,
  type ProbeResult
} from '@sema/shared'

export interface FetchResponse {
  ok: boolean
  status: number
  json(): Promise<unknown>
}

export type FetchLike = (
  url: string,
  init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal }
) => Promise<FetchResponse>

export interface ProbeDeps {
  fetch: FetchLike
  timeoutMs?: number
  /**
   * Main-only diagnostic seam. The provider's error text is logged (redacted
   * there) but is deliberately not part of ProbeResult, which the renderer sees.
   */
  onProviderMessage?: (message: string | null) => void
  /** Test seam for preset `run-session` headers; production gets a fresh id per probe. */
  runSessionId?: string
}

const DEFAULT_TIMEOUT_MS = 8_000

/**
 * Append an endpoint to the service root without losing its query string.
 * `https://host/v1?api-version=1` becomes `https://host/v1/models?api-version=1`.
 */
function endpointUrl(baseUrl: string, endpoint: string): string {
  const queryAt = baseUrl.indexOf('?')
  const root = queryAt === -1 ? baseUrl : baseUrl.slice(0, queryAt)
  const query = queryAt === -1 ? '' : baseUrl.slice(queryAt)
  return `${root}/${endpoint}${query}`
}

/** The one alternate the probe tries after a 404: append `/v1`, or strip a typed one. */
function alternateBaseUrl(baseUrl: string): string {
  const queryAt = baseUrl.indexOf('?')
  const root = queryAt === -1 ? baseUrl : baseUrl.slice(0, queryAt)
  const query = queryAt === -1 ? '' : baseUrl.slice(queryAt)
  const alternate = /\/v1$/iu.test(root) ? root.slice(0, -3) : `${root}/v1`
  return `${alternate}${query}`
}

type Attempt = { reached: true; response: FetchResponse } | { reached: false; result: ProbeResult }

async function requestOnce(
  url: string,
  headers: Record<string, string>,
  deps: ProbeDeps
): Promise<Attempt> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  try {
    const response = await deps.fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal
    })
    return { reached: true, response }
  } catch {
    return {
      reached: false,
      result: controller.signal.aborted ? { kind: 'timeout' } : { kind: 'unreachable' }
    }
  } finally {
    clearTimeout(timer)
  }
}

function extractModelEntries(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload
  if (!payload || typeof payload !== 'object') return []
  if (Array.isArray((payload as { data?: unknown }).data))
    return (payload as { data: unknown[] }).data
  if (Array.isArray((payload as { models?: unknown }).models)) {
    return (payload as { models: unknown[] }).models
  }
  return []
}

function extractModels(payload: unknown): string[] {
  const list = extractModelEntries(payload)

  const ids = list
    .map((entry) => {
      if (typeof entry === 'string') return entry
      if (!entry || typeof entry !== 'object') return null
      const record = entry as { id?: unknown; name?: unknown; model?: unknown }
      const id = record.id ?? record.name ?? record.model
      return typeof id === 'string' ? id : null
    })
    .filter((id): id is string => Boolean(id && id.trim()))

  return [...new Set(ids)]
}

function jsonBodyWithModels(response: FetchResponse): Promise<unknown> {
  return response.json()
}

/** The provider's own error text, when its JSON error body names one. */
export function probeProviderMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  const error = record['error']
  if (error && typeof error === 'object') {
    const message = (error as Record<string, unknown>)['message']
    if (typeof message === 'string' && message.trim() !== '') return message
  }
  if (typeof error === 'string' && error.trim() !== '') return error
  const message = record['message']
  return typeof message === 'string' && message.trim() !== '' ? message : null
}

function mapSuccess(
  response: FetchResponse,
  payload: unknown,
  resolvedBaseUrl: string | null
): ProbeResult {
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      return { kind: 'auth', status: response.status }
    }
    if (response.status === 404) return { kind: 'not-found', status: response.status }
    return { kind: 'http', status: response.status }
  }
  const models = extractModels(payload)
  if (models.length === 0) return { kind: 'empty', resolvedBaseUrl }
  const efforts = endpointEffortsFromEntries(extractModelEntries(payload))
  return {
    kind: 'ok',
    models,
    resolvedBaseUrl,
    ...(Object.keys(efforts).length > 0 ? { efforts } : {})
  }
}

/**
 * `获取模型列表`: GET {base}/models, retry the other `/v1` form once on 404.
 * Preset-required headers are part of setup too, so a preset connection works
 * from its key alone even when `/models` gates on one. This is the only
 * connection test; it never writes anything.
 */
export async function probeModels(request: ProbeRequest, deps: ProbeDeps): Promise<ProbeResult> {
  deps.onProviderMessage?.(null)
  const normalized = normalizeBaseUrl(request.baseUrl)
  if (!normalized.ok) return { kind: 'invalid-url', reason: normalized.kind }

  const baseUrl = normalized.baseUrl
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...request.headers
  }
  const required = presetRequiredHeaders(
    baseUrl,
    { runSessionId: deps.runSessionId ?? randomUUID() },
    headers
  )
  Object.assign(headers, required)
  const apiKey = request.apiKey?.trim()
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`

  const direct = await requestOnce(endpointUrl(baseUrl, 'models'), headers, deps)
  if (!direct.reached) return direct.result

  if (direct.response.status !== 404) {
    let payload: unknown
    try {
      payload = await jsonBodyWithModels(direct.response)
    } catch {
      payload = null
    }
    if (!direct.response.ok) deps.onProviderMessage?.(probeProviderMessage(payload))
    return mapSuccess(direct.response, payload, null)
  }

  const alternateUrl = alternateBaseUrl(baseUrl)
  const alternate = await requestOnce(endpointUrl(alternateUrl, 'models'), headers, deps)
  if (!alternate.reached) return alternate.result

  let payload: unknown
  try {
    payload = await jsonBodyWithModels(alternate.response)
  } catch {
    payload = null
  }
  if (!alternate.response.ok) deps.onProviderMessage?.(probeProviderMessage(payload))
  const result = mapSuccess(alternate.response, payload, alternateUrl)
  return result
}

/** Visible for the probe-cache evidence line: a local origin needs no key. */
export function probeNeedsKey(baseUrl: string): boolean {
  return !isLocalOrigin(baseUrl)
}
