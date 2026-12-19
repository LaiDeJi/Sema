import { describe, expect, it } from 'vitest'
import type { ConnectionRecord, ProbeResult } from '@sema/shared'
import { applyRunVerification, applyVerification } from './verify'

const record: ConnectionRecord = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com',
  resolvedBaseUrl: 'https://api.deepseek.com/v1',
  modelId: 'deepseek-chat',
  credentialId: 'cred-1',
  verifiedAt: '2026-11-20T08:00:00.000Z'
}

const now = '2026-11-21T09:00:00.000Z'

function verify(probe: ProbeResult): ReturnType<typeof applyVerification> {
  return applyVerification(record, probe, now)
}

describe('connection verification', () => {
  it('stamps a non-empty success and keeps the resolved alternate', () => {
    const result = verify({
      kind: 'ok',
      models: ['deepseek-chat'],
      resolvedBaseUrl: 'https://api.deepseek.com/v1'
    })

    expect(result.changed).toBe(true)
    expect(result.record.verifiedAt).toBe(now)
    expect(result.record.resolvedBaseUrl).toBe('https://api.deepseek.com/v1')
  })

  it('is stamp-only: a success never rewrites the catalog or its efforts', () => {
    const catalog = {
      models: ['deepseek-chat'],
      efforts: { 'deepseek-chat': ['low', 'high'] },
      evidence: 'evidence-1'
    }
    const withCatalog = { ...record, modelCatalog: catalog }
    const result = applyVerification(
      withCatalog,
      {
        kind: 'ok',
        models: ['some-other-model'],
        resolvedBaseUrl: 'https://api.deepseek.com/v1',
        efforts: { 'some-other-model': ['max'] }
      },
      now
    )

    expect(result.record.verifiedAt).toBe(now)
    expect(result.record.modelCatalog).toEqual(catalog)
  })

  it('records a newly resolved alternate on success', () => {
    const result = applyVerification(
      { ...record, resolvedBaseUrl: null },
      { kind: 'ok', models: ['deepseek-chat'], resolvedBaseUrl: 'https://api.deepseek.com/v1' },
      now
    )

    expect(result.record.resolvedBaseUrl).toBe('https://api.deepseek.com/v1')
  })

  it('records an alternate that answered with an empty 200 without stamping it', () => {
    const result = applyVerification(
      { ...record, verifiedAt: null, resolvedBaseUrl: null },
      { kind: 'empty', resolvedBaseUrl: 'https://api.deepseek.com/v1' },
      now
    )

    expect(result.changed).toBe(true)
    expect(result.record.verifiedAt).toBeNull()
    expect(result.record.resolvedBaseUrl).toBe('https://api.deepseek.com/v1')
  })

  it('clears the stamp and resolved endpoint on auth and not-found', () => {
    const auth = verify({ kind: 'auth', status: 401 })
    expect(auth.changed).toBe(true)
    expect(auth.record.verifiedAt).toBeNull()
    expect(auth.record.resolvedBaseUrl).toBeNull()

    const missing = verify({ kind: 'not-found', status: 404 })
    expect(missing.changed).toBe(true)
    expect(missing.record.verifiedAt).toBeNull()
    expect(missing.record.resolvedBaseUrl).toBeNull()
  })

  it('leaves the stamp alone on an empty 200, network failure, timeout or http error', () => {
    for (const probe of [
      { kind: 'empty', resolvedBaseUrl: null },
      { kind: 'unreachable' },
      { kind: 'timeout' },
      { kind: 'http', status: 429 }
    ] satisfies ProbeResult[]) {
      const result = verify(probe)
      expect(result.changed).toBe(false)
      expect(result.record.verifiedAt).toBe(record.verifiedAt)
      expect(result.record.resolvedBaseUrl).toBe(record.resolvedBaseUrl)
    }
  })

  it('does not invent a stamp for a saved record with no stamp on a non-stamp result', () => {
    const unverified = { ...record, verifiedAt: null }
    const result = applyVerification(unverified, { kind: 'timeout' }, now)

    expect(result.changed).toBe(false)
    expect(result.record.verifiedAt).toBeNull()
  })
})

describe('run verification coupling', () => {
  it('stamps a successful inference and keeps the resolved endpoint', () => {
    const result = applyRunVerification(record, 'success', now)
    expect(result.changed).toBe(true)
    expect(result.record.verifiedAt).toBe(now)
    expect(result.record.resolvedBaseUrl).toBe(record.resolvedBaseUrl)
  })

  it('clears the stamp on auth and model failures', () => {
    for (const outcome of ['auth', 'model'] as const) {
      const result = applyRunVerification(record, outcome, now)
      expect(result.changed).toBe(true)
      expect(result.record.verifiedAt).toBeNull()
      // The run proved the endpoint is reachable; the probe result survives.
      expect(result.record.resolvedBaseUrl).toBe(record.resolvedBaseUrl)
    }
  })

  it('leaves the stamp alone for every other failure kind', () => {
    const result = applyRunVerification(record, null, now)
    expect(result.changed).toBe(false)
    expect(result.record).toBe(record)
  })

  it('reports no change when there was no stamp to clear', () => {
    const result = applyRunVerification({ ...record, verifiedAt: null }, 'auth', now)
    expect(result.changed).toBe(false)
    expect(result.record.verifiedAt).toBeNull()
  })
})
