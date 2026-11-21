import { describe, expect, it } from 'vitest'
import {
  ConnectionDraftSchema,
  ConnectionFileSchema,
  ConnectionRecordSchema,
  connectionKeyState,
  isLocalOrigin,
  normalizeBaseUrl,
  originOf,
  sanitizeConnectionFile
} from './connection'

const record = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  resolvedBaseUrl: null,
  modelId: 'deepseek-chat',
  credentialId: 'cred-1',
  verifiedAt: '2026-11-21T08:00:00.000Z'
}

describe('connection record', () => {
  it('parses the record shape and keeps secret or derived fields out', () => {
    const parsed = ConnectionRecordSchema.parse({
      ...record,
      apiKey: 'sk-secret',
      hasKey: true,
      modelLabel: 'DeepSeek Chat',
      presetId: 'deepseek',
      lastError: 'auth'
    })

    expect(parsed).not.toHaveProperty('apiKey')
    expect(parsed).not.toHaveProperty('hasKey')
    expect(parsed).not.toHaveProperty('modelLabel')
    expect(parsed).not.toHaveProperty('presetId')
    expect(parsed).not.toHaveProperty('lastError')
    expect(parsed.credentialId).toBe('cred-1')
  })

  it('requires a trimmed name of 1-24 characters', () => {
    expect(ConnectionRecordSchema.safeParse({ ...record, name: '   ' }).success).toBe(false)
    expect(ConnectionRecordSchema.safeParse({ ...record, name: '字'.repeat(25) }).success).toBe(
      false
    )
    expect(ConnectionRecordSchema.parse({ ...record, name: '  DeepSeek  ' }).name).toBe('DeepSeek')
  })

  it('accepts advanced data and a quirk', () => {
    const parsed = ConnectionRecordSchema.parse({
      ...record,
      resolvedBaseUrl: 'https://api.deepseek.com',
      headers: { 'x-tenant': 'sema' },
      requestBody: { temperature: 0.2 },
      providerOptions: { reasoningEffort: 'low' },
      quirks: 'json-object'
    })

    expect(parsed.headers?.['x-tenant']).toBe('sema')
    expect(parsed.quirks).toBe('json-object')
  })
})

describe('connection draft', () => {
  it('carries a write-only key and no lifecycle fields', () => {
    const parsed = ConnectionDraftSchema.parse({
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      modelId: 'deepseek-chat',
      apiKey: 'sk-secret',
      credentialId: 'never-from-renderer',
      resolvedBaseUrl: 'https://api.deepseek.com',
      verifiedAt: '2026-11-21T08:00:00.000Z'
    })

    expect(parsed.apiKey).toBe('sk-secret')
    expect(parsed).not.toHaveProperty('credentialId')
    expect(parsed).not.toHaveProperty('resolvedBaseUrl')
    expect(parsed).not.toHaveProperty('verifiedAt')
  })
})

describe('base URL normalization', () => {
  it('trims, strips trailing slashes and keeps the path', () => {
    expect(normalizeBaseUrl('  https://api.deepseek.com/v1///  ')).toEqual({
      ok: true,
      baseUrl: 'https://api.deepseek.com/v1'
    })
  })

  it('rejects a non-http scheme', () => {
    expect(normalizeBaseUrl('ftp://api.deepseek.com/v1')).toEqual({ ok: false, kind: 'scheme' })
    expect(normalizeBaseUrl('not a url')).toEqual({ ok: false, kind: 'scheme' })
  })

  it('rejects a path that is already an endpoint', () => {
    expect(normalizeBaseUrl('https://api.deepseek.com/v1/models')).toEqual({
      ok: false,
      kind: 'path'
    })
    expect(normalizeBaseUrl('https://api.deepseek.com/v1/chat/completions')).toEqual({
      ok: false,
      kind: 'path'
    })
  })
})

describe('origin comparison', () => {
  it('normalizes default ports, host case and paths', () => {
    expect(originOf('https://API.DeepSeek.com:443/v1')).toBe('https://api.deepseek.com')
    expect(originOf('http://example.com:80/a/b')).toBe('http://example.com')
    expect(originOf('http://example.com:8080/a')).toBe('http://example.com:8080')
    expect(originOf('not a url')).toBeNull()
  })

  it('recognizes the local hosts that may run keyless', () => {
    expect(isLocalOrigin('http://localhost:11434/v1')).toBe(true)
    expect(isLocalOrigin('http://127.0.0.1:1234/v1')).toBe(true)
    expect(isLocalOrigin('http://0.0.0.0:8080/v1')).toBe(true)
    expect(isLocalOrigin('http://[::1]:8080/v1')).toBe(true)
    expect(isLocalOrigin('http://192.168.1.5:8080/v1')).toBe(false)
    expect(isLocalOrigin('https://localhost.evil.com/v1')).toBe(false)
  })

  it('keeps the saved key for the same origin and clears it across origins', () => {
    const saved = { baseUrl: 'https://api.deepseek.com/v1' }
    expect(connectionKeyState('https://api.deepseek.com/v2', saved)).toBe('saved')
    expect(connectionKeyState('https://API.deepseek.com:443/other', saved)).toBe('saved')
    expect(connectionKeyState('https://api.deepseek.com:8443/v1', saved)).toBe('changed')
    expect(connectionKeyState('http://api.deepseek.com/v1', saved)).toBe('changed')
    expect(connectionKeyState('https://api.openai.com/v1', saved)).toBe('changed')
    expect(connectionKeyState('https://api.deepseek.com/v1', null)).toBe('none')
  })
})

describe('connections file', () => {
  it('holds exactly one nullable connection', () => {
    expect(ConnectionFileSchema.parse({ schemaVersion: 1, connection: null })).toEqual({
      schemaVersion: 1,
      connection: null
    })
    expect(ConnectionFileSchema.safeParse({ schemaVersion: 1, connection: [record] }).success).toBe(
      false
    )
  })

  it('drops unknown keys and records a warning for each', () => {
    const { value, warnings } = sanitizeConnectionFile({
      schemaVersion: 1,
      activeId: 'cred-1',
      connection: { ...record, presetId: 'deepseek' },
      extra: true
    })

    expect(value).toEqual({ schemaVersion: 1, connection: record })
    expect(warnings).toHaveLength(3)
    expect(warnings.join('\n')).toContain('activeId')
    expect(warnings.join('\n')).toContain('connection.presetId')
  })
})
