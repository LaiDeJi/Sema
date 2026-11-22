import type { ProbeResult, RunFailureKind } from '@sema/shared'
import type { LogRecord } from './log-writer'

export interface ProbeLogInput {
  result: ProbeResult
  baseUrl: string
  /** The saved model for `测试连接`; blank for a pre-save form probe. */
  model: string
  elapsedMs: number
  /** The provider's own error text, redacted by the writer before it is stored. */
  providerMessage?: string | null
  secrets?: readonly string[]
}

export function probeFailureKind(result: ProbeResult): RunFailureKind | null {
  switch (result.kind) {
    case 'ok':
    case 'empty':
    case 'invalid-url':
    case 'missing-key':
      return null
    case 'auth':
      return 'auth'
    case 'not-found':
      return 'model'
    case 'unreachable':
      return 'network'
    case 'timeout':
      return 'timeout'
    case 'http':
      if (result.status === 429) return 'rate'
      return result.status >= 500 ? 'server' : 'network'
  }
}

export function probeHttpStatus(result: ProbeResult): number | null {
  switch (result.kind) {
    case 'auth':
    case 'not-found':
    case 'http':
      return result.status
    default:
      return null
  }
}

function endpointHost(baseUrl: string): string | null {
  try {
    return new URL(baseUrl).host || null
  } catch {
    return null
  }
}

/**
 * One Settings log line for a failed probe (docs/design/settings.md:174-180).
 * Success and an empty 200 write nothing. The message is a fixed summary, so
 * provider text, headers, and the key never reach this record in the first
 * place; the writer still applies its generic redaction as a backstop.
 */
export function probeLogRecord(input: ProbeLogInput): LogRecord | null {
  const { result } = input
  if (result.kind === 'ok' || result.kind === 'empty') return null

  const status = probeHttpStatus(result)
  const failureKind = probeFailureKind(result)
  const synthetic =
    status === null
      ? `models probe failed: ${result.kind}`
      : `models probe failed: ${result.kind} (HTTP ${status})`
  const message = input.providerMessage?.trim() ? input.providerMessage : synthetic

  return {
    profileId: null,
    surface: 'settings',
    failureKind,
    endpointHost: endpointHost(input.baseUrl),
    model: input.model,
    httpStatus: status,
    providerMessage: message,
    ...(input.secrets !== undefined ? { secrets: input.secrets } : {}),
    elapsedMs: input.elapsedMs
  }
}
