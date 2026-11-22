import { isLocalOrigin, normalizeBaseUrl, type ProbeRequest, type ProbeResult } from '@sema/shared'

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
}

const DEFAULT_TIMEOUT_MS = 8_000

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

function extractModels(payload: unknown): string[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object'
      ? Array.isArray((payload as { data?: unknown }).data)
        ? (payload as { data: unknown[] }).data
        : Array.isArray((payload as { models?: unknown }).models)
          ? (payload as { models: unknown[] }).models
          : []
      : []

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
  return { kind: 'ok', models, resolvedBaseUrl }
}

/**
 * `获取模型列表`: GET {base}/models, retry the `/v1` alternate once on 404.
 * This is the only connection test; it never writes anything.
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
  const apiKey = request.apiKey?.trim()
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`

  const direct = await requestOnce(`${baseUrl}/models`, headers, deps)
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

  // The `/v1` alternate is only meaningful when the typed base has no version.
  if (/\/v1$/i.test(baseUrl)) {
    return { kind: 'not-found', status: 404 }
  }

  const alternateUrl = `${baseUrl}/v1`
  const alternate = await requestOnce(`${alternateUrl}/models`, headers, deps)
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
