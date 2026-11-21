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

  if (probe.kind === 'auth' || probe.kind === 'not-found') {
    return {
      record: { ...record, resolvedBaseUrl: null, verifiedAt: null },
      changed: record.verifiedAt !== null || record.resolvedBaseUrl !== null
    }
  }

  return { record, changed: false }
}
