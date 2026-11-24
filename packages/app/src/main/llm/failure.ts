import { APICallError, JSONParseError, NoObjectGeneratedError } from 'ai'
import { isLocalOrigin, type RunFailure } from '@sema/shared'

/**
 * Provider failures in the shared eight-kind envelope
 * (docs/design/llm-call-states.md:127-149).
 *
 * The raw provider text is returned separately for the main-process log; it is
 * never part of `RunFailure`, so it cannot reach the renderer. Feedback and
 * topics share this mapping so the same endpoint behaves the same way.
 */
export interface MappedFailure {
  failure: RunFailure
  httpStatus: number | null
  providerMessage: string | null
}

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT'
])

function networkCode(error: unknown): string | null {
  let current: unknown = error
  for (let depth = 0; current !== null && current !== undefined && depth < 6; depth += 1) {
    if (typeof current === 'object') {
      const code = (current as { code?: unknown }).code
      if (typeof code === 'string' && NETWORK_CODES.has(code)) return code
      current = (current as { cause?: unknown }).cause
    } else {
      break
    }
  }
  return null
}

function isFetchFailure(error: unknown): boolean {
  return error instanceof TypeError && /fetch failed|network/iu.test(error.message)
}

function retryAfterSeconds(headers: Record<string, string> | undefined): number | undefined {
  if (!headers) return undefined
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === 'retry-after')
  if (!entry) return undefined
  const seconds = Number.parseInt(entry[1], 10)
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined
}

export function mapProviderFailure(error: unknown, baseUrl: string): MappedFailure {
  if (APICallError.isInstance(error)) {
    const status = error.statusCode
    // The adapter wraps transport failures (socket closed, DNS, TLS) in an
    // APICallError with no status. Those are network failures, not invalid
    // output, even though they share the class.
    if (
      status === undefined &&
      (networkCode(error) !== null ||
        isFetchFailure(error) ||
        /other side closed|terminated|socket|fetch failed/iu.test(error.message))
    ) {
      return {
        failure: {
          kind: 'network',
          scope: isLocalOrigin(baseUrl) ? 'local' : 'remote'
        },
        httpStatus: null,
        providerMessage: error.cause instanceof Error ? error.cause.message : error.message
      }
    }

    // The adapter's own message is often generic ("Failed to process
    // successful response"); its cause is the useful provider-side detail, and
    // both stay in the log only.
    const cause = error.cause instanceof Error ? error.cause.message : undefined
    const message =
      [cause, error.responseBody?.trim(), error.message].filter(Boolean).join(' | ') || 'http error'
    if (status === 401 || status === 403) {
      return {
        failure: { kind: 'auth', ...(status !== undefined ? { httpStatus: status } : {}) },
        httpStatus: status ?? null,
        providerMessage: message
      }
    }
    if (status === 404) {
      return {
        failure: { kind: 'model', httpStatus: status },
        httpStatus: status,
        providerMessage: message
      }
    }
    if (status === 429) {
      const wait = retryAfterSeconds(error.responseHeaders)
      return {
        failure: {
          kind: 'rate',
          httpStatus: 429,
          ...(wait !== undefined ? { retryAfterSeconds: wait } : {})
        },
        httpStatus: 429,
        providerMessage: message
      }
    }
    if (status !== undefined && status >= 500) {
      return {
        failure: { kind: 'server', httpStatus: status },
        httpStatus: status,
        providerMessage: message
      }
    }
    // The endpoint answered and refused the request itself — a policy, header,
    // or request-shape rejection. The model never ran, so this is not invalid
    // output and a retry alone cannot fix it.
    if (status !== undefined && status >= 400) {
      return {
        failure: { kind: 'rejected', httpStatus: status },
        httpStatus: status,
        providerMessage: message
      }
    }
    return {
      failure: { kind: 'invalid', ...(status !== undefined ? { httpStatus: status } : {}) },
      httpStatus: status ?? null,
      providerMessage: message
    }
  }

  if (networkCode(error) !== null || isFetchFailure(error)) {
    return {
      failure: {
        kind: 'network',
        scope: isLocalOrigin(baseUrl) ? 'local' : 'remote'
      },
      httpStatus: null,
      providerMessage: error instanceof Error ? error.message : String(error)
    }
  }

  // Invalid/truncated output: the raw generated text is the useful log detail
  // (capped and redacted by the writer), never a renderer state.
  if (NoObjectGeneratedError.isInstance(error) && error.text) {
    return { failure: { kind: 'invalid' }, httpStatus: null, providerMessage: error.text }
  }
  if (JSONParseError.isInstance(error)) {
    return { failure: { kind: 'invalid' }, httpStatus: null, providerMessage: error.text }
  }

  return {
    failure: { kind: 'invalid' },
    httpStatus: null,
    providerMessage: error instanceof Error ? error.message : String(error)
  }
}
