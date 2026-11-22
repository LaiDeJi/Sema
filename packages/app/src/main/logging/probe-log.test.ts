import { describe, expect, it } from 'vitest'
import { probeLogRecord } from './probe-log'

const base = {
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  elapsedMs: 120,
  secrets: ['sk-secret']
}

describe('probe failure log records', () => {
  it('writes nothing for a successful probe', () => {
    expect(
      probeLogRecord({
        ...base,
        result: { kind: 'ok', models: ['deepseek-chat'], resolvedBaseUrl: null }
      })
    ).toBeNull()
  })

  it('writes nothing for an empty model list', () => {
    expect(probeLogRecord({ ...base, result: { kind: 'empty', resolvedBaseUrl: null } })).toBeNull()
  })

  it('carries the settings surface, endpoint host, status, and failure kind', () => {
    expect(probeLogRecord({ ...base, result: { kind: 'auth', status: 401 } })).toMatchObject({
      profileId: null,
      surface: 'settings',
      failureKind: 'auth',
      endpointHost: 'api.deepseek.com',
      model: 'deepseek-chat',
      httpStatus: 401,
      elapsedMs: 120
    })
  })

  it('maps the probe kinds onto the shared failure vocabulary', () => {
    expect(
      probeLogRecord({ ...base, result: { kind: 'not-found', status: 404 } })?.failureKind
    ).toBe('model')
    expect(probeLogRecord({ ...base, result: { kind: 'unreachable' } })?.failureKind).toBe(
      'network'
    )
    expect(probeLogRecord({ ...base, result: { kind: 'timeout' } })?.failureKind).toBe('timeout')
    expect(probeLogRecord({ ...base, result: { kind: 'http', status: 429 } })?.failureKind).toBe(
      'rate'
    )
    expect(probeLogRecord({ ...base, result: { kind: 'http', status: 503 } })?.failureKind).toBe(
      'server'
    )
    expect(probeLogRecord({ ...base, result: { kind: 'http', status: 418 } })?.failureKind).toBe(
      'network'
    )
  })

  it('keeps a probe that never reached the network out of the failure kinds', () => {
    const record = probeLogRecord({
      ...base,
      result: { kind: 'invalid-url', reason: 'scheme' }
    })
    expect(record).toMatchObject({
      surface: 'settings',
      failureKind: null,
      httpStatus: null
    })
    expect(record?.providerMessage).toContain('invalid-url')
  })

  it('carries the provider message and the key as a redaction secret', () => {
    const record = probeLogRecord({
      ...base,
      result: { kind: 'auth', status: 401 },
      providerMessage: 'bad key sk-secret'
    })
    expect(record?.providerMessage).toBe('bad key sk-secret')
    expect(record?.secrets).toEqual(['sk-secret'])
    // The writer redacts with that secret before the line lands on disk.
    expect(record?.providerMessage).not.toContain('[redacted]')
  })
})
