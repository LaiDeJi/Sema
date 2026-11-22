import type { ConnectionRecord, ProbeResult } from '@sema/shared'

export interface VerificationUpdate {
  record: ConnectionRecord
  /** False when the probe proved nothing and the stored record stays as is. */
  changed: boolean
}

/**
 * `测试连接` / `重试` on the saved record (docs/design/settings.md):
 * a non-empty `/models` success stamps `verifiedAt` and keeps the resolved
 * alternate; auth (401/403) and model-not-found clear both; an empty 200,
 * network, 429, 5xx and timeout leave the stored evidence alone.
 */
export function applyVerification(
  record: ConnectionRecord,
  probe: ProbeResult,
  now: string
): VerificationUpdate {
  if (probe.kind === 'ok' && probe.models.length > 0) {
    return {
      record: {
        ...record,
        resolvedBaseUrl: probe.resolvedBaseUrl,
        verifiedAt: now
      },
      changed: true
    }
  }

  if (probe.kind === 'empty' && probe.resolvedBaseUrl !== null) {
    // The /v1 alternate answered, so keep it; an empty 200 never stamps.
    return {
      record: { ...record, resolvedBaseUrl: probe.resolvedBaseUrl },
      changed: record.resolvedBaseUrl !== probe.resolvedBaseUrl
    }
  }

  if (probe.kind === 'auth' || probe.kind === 'not-found') {
    return {
      record: { ...record, resolvedBaseUrl: null, verifiedAt: null },
      changed: record.verifiedAt !== null || record.resolvedBaseUrl !== null
    }
  }

  return { record, changed: false }
}

/**
 * Run-driven verification (docs/design/llm-call-states.md:150-155). Inference
 * is stronger evidence than `/models`: a successful run stamps the record; an
 * auth (401/403) or model-not-found failure clears the stamp but keeps the
 * resolved endpoint the probe found. Network, 429, 5xx, timeout, and invalid
 * output leave the evidence untouched.
 */
export function applyRunVerification(
  record: ConnectionRecord,
  outcome: 'success' | 'auth' | 'model' | null,
  now: string
): VerificationUpdate {
  if (outcome === 'success') {
    return { record: { ...record, verifiedAt: now }, changed: record.verifiedAt !== now }
  }

  if (outcome === 'auth' || outcome === 'model') {
    return {
      record: { ...record, verifiedAt: null },
      changed: record.verifiedAt !== null
    }
  }

  return { record, changed: false }
}
