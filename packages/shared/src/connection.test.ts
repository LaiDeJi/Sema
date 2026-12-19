import { describe, expect, it } from 'vitest'
import {
  ConnectionDraftSchema,
  ConnectionFileSchema,
  ConnectionModelsCacheRequestSchema,
  ConnectionRecordSchema,
  EndpointEffortsSchema,
  connectionCatalogEvidence,
  connectionCatalogIsCurrent,
  connectionKeyState,
  findReservedRequestBodyKey,
  hasAdvancedConnectionData,
  headerIssue,
  isLocalOrigin,
  normalizeBaseUrl,
  normalizeConnectionModels,
  originOf,
  parseConnectionJsonObject,
  sanitizeConnectionFile,
  toConnectionView,
  validateConnectionAdvanced,
  validateConnectionHeaders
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

describe('advanced connection validation', () => {
  it('accepts HTTP-token header names', () => {
    expect(headerIssue('X-Tenant_1', 'sema')).toBeNull()
    expect(headerIssue("x-custom!#$%&'*+-.^_`|~", 'v')).toBeNull()
  })

  it('rejects a header name that is not an HTTP token', () => {
    expect(headerIssue('X Tenant', 'sema')?.kind).toBe('name')
    expect(headerIssue('X-Tenant:', 'sema')?.kind).toBe('name')
    expect(headerIssue('', 'sema')?.kind).toBe('name')
  })

  it('rejects a CR or LF in a header value', () => {
    expect(headerIssue('X-Tenant', 'sem\ra')?.kind).toBe('value')
    expect(headerIssue('X-Tenant', 'sem\na')?.kind).toBe('value')
    expect(headerIssue('X-Tenant', 'sema')).toBeNull()
  })

  it('rejects duplicates case-insensitively', () => {
    expect(headerIssue('X-Tenant', 'a', new Set(['x-tenant']))?.kind).toBe('duplicate')
    expect(headerIssue('X-Other', 'a', new Set(['x-tenant']))).toBeNull()
  })

  it('rejects auth and transport headers that the app owns', () => {
    for (const name of [
      'authorization',
      'Proxy-Authorization',
      'x-api-key',
      'API-KEY',
      'content-type',
      'Content-Length',
      'host'
    ]) {
      expect(headerIssue(name, 'value')?.kind).toBe('protected')
    }
  })

  it('reports the first bad header in the record order', () => {
    expect(
      validateConnectionHeaders({
        'X-Tenant': 'sema',
        'Bad Name': 'value'
      })
    ).toEqual({ kind: 'name', name: 'Bad Name' })

    expect(
      validateConnectionHeaders({
        'X-Tenant': 'sema',
        'x-tenant': 'again'
      })
    ).toEqual({ kind: 'duplicate', name: 'x-tenant' })
  })

  it('parses only a JSON object and treats a blank field as absent', () => {
    expect(parseConnectionJsonObject('   ')).toEqual({ ok: true, value: undefined })
    expect(parseConnectionJsonObject('{"temperature":0.2}')).toEqual({
      ok: true,
      value: { temperature: 0.2 }
    })
    expect(parseConnectionJsonObject('[]')).toEqual({ ok: false })
    expect(parseConnectionJsonObject('null')).toEqual({ ok: false })
    expect(parseConnectionJsonObject('"text"')).toEqual({ ok: false })
    expect(parseConnectionJsonObject('{oops}')).toEqual({ ok: false })
  })

  it('names the first reserved request-body key', () => {
    expect(findReservedRequestBodyKey({ temperature: 0.2, model: 'evil' })).toBe('model')
    expect(findReservedRequestBodyKey({ tools: [], messages: [] })).toBe('tools')
    expect(findReservedRequestBodyKey({ temperature: 0.2 })).toBeNull()
  })

  it('validates advanced fields in form order', () => {
    expect(
      validateConnectionAdvanced({
        headers: { Authorization: 'Bearer nope' },
        requestBody: { model: 'evil' }
      })
    ).toEqual({ field: 'headers', kind: 'protected', name: 'Authorization' })

    expect(validateConnectionAdvanced({ requestBody: { top_k: 10 } })).toBeNull()
    expect(validateConnectionAdvanced({ requestBody: { stream: true } })).toEqual({
      field: 'requestBody',
      kind: 'reserved',
      key: 'stream'
    })
  })

  it('marks advanced data only when a field is non-empty', () => {
    expect(hasAdvancedConnectionData({})).toBe(false)
    expect(hasAdvancedConnectionData({ headers: {} })).toBe(false)
    expect(hasAdvancedConnectionData({ quirks: 'default' })).toBe(false)
    expect(hasAdvancedConnectionData({ headers: { 'X-Tenant': 'sema' } })).toBe(true)
    expect(hasAdvancedConnectionData({ requestBody: { temperature: 0.2 } })).toBe(true)
    expect(hasAdvancedConnectionData({ providerOptions: { reasoningEffort: 'low' } })).toBe(true)
    expect(hasAdvancedConnectionData({ quirks: 'json-object' })).toBe(true)
  })

  it('refuses invalid advanced data in a draft before it reaches main', () => {
    expect(
      ConnectionDraftSchema.safeParse({
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        modelId: 'deepseek-chat',
        headers: { 'Bad Name': 'x' }
      }).success
    ).toBe(false)
    expect(
      ConnectionDraftSchema.safeParse({
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        modelId: 'deepseek-chat',
        requestBody: { messages: [] }
      }).success
    ).toBe(false)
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

describe('connection model catalog', () => {
  const credentialVersion = 'gen-1'
  const evidence = connectionCatalogEvidence({
    baseUrl: record.baseUrl,
    resolvedBaseUrl: record.resolvedBaseUrl,
    credentialId: record.credentialId,
    credentialVersion,
    headers: undefined,
    requestBody: undefined,
    providerOptions: undefined,
    quirks: undefined
  })
  const cached = {
    ...record,
    credentialVersion,
    modelCatalog: { models: ['deepseek-chat', 'deepseek-reasoner'], evidence }
  }

  it('trims and de-duplicates a fetched list', () => {
    expect(normalizeConnectionModels([' a ', 'b', 'a', '  ', 'b'])).toEqual(['a', 'b'])
  })

  it('shows the catalog only when the endpoint, credential generation, and advanced data still match', () => {
    expect(toConnectionView(cached, true).modelCatalog?.models).toEqual([
      'deepseek-chat',
      'deepseek-reasoner'
    ])
    expect(toConnectionView({ ...cached, credentialVersion: 'gen-2' }, true)).not.toHaveProperty(
      'modelCatalog'
    )
    expect(
      toConnectionView({ ...cached, baseUrl: 'https://api.deepseek.com/v2' }, true)
    ).not.toHaveProperty('modelCatalog')
    expect(
      toConnectionView({ ...cached, headers: { 'x-tenant': 'sema' } }, true)
    ).not.toHaveProperty('modelCatalog')
    expect(
      toConnectionView({ ...cached, requestBody: { temperature: 0.2 } }, true)
    ).not.toHaveProperty('modelCatalog')
    expect(toConnectionView({ ...cached, providerOptions: { a: 1 } }, true)).not.toHaveProperty(
      'modelCatalog'
    )
    expect(toConnectionView({ ...cached, quirks: 'json-object' }, true)).not.toHaveProperty(
      'modelCatalog'
    )
    expect(toConnectionView({ ...cached, credentialId: 'cred-2' }, true)).not.toHaveProperty(
      'modelCatalog'
    )
    expect(
      toConnectionView({ ...cached, resolvedBaseUrl: 'https://api.deepseek.com' }, true)
    ).not.toHaveProperty('modelCatalog')
    expect(connectionCatalogIsCurrent(cached)).toBe(true)
  })

  it('keeps the catalog across a name, model, verification-stamp, or key-presence change', () => {
    const renamed = {
      ...cached,
      name: 'My DeepSeek',
      modelId: 'deepseek-reasoner',
      verifiedAt: '2026-11-22T08:00:00.000Z'
    }

    expect(toConnectionView(renamed, true).modelCatalog?.models).toEqual([
      'deepseek-chat',
      'deepseek-reasoner'
    ])
    expect(toConnectionView(cached, false).modelCatalog?.models).toEqual([
      'deepseek-chat',
      'deepseek-reasoner'
    ])
  })

  it('treats header names as case-insensitive in the cache identity', () => {
    expect(
      connectionCatalogEvidence({
        baseUrl: record.baseUrl,
        resolvedBaseUrl: null,
        credentialId: 'cred-1',
        credentialVersion,
        headers: { 'X-Tenant': 'sema' }
      })
    ).toBe(
      connectionCatalogEvidence({
        baseUrl: record.baseUrl,
        resolvedBaseUrl: null,
        credentialId: 'cred-1',
        credentialVersion,
        headers: { 'x-tenant': 'sema' }
      })
    )
  })

  it('accepts a fresh model list on a save draft and hides the cache evidence from the view', () => {
    const draft = ConnectionDraftSchema.parse({
      name: 'DeepSeek',
      baseUrl: record.baseUrl,
      modelId: record.modelId,
      models: ['deepseek-chat']
    })
    expect(draft.models).toEqual(['deepseek-chat'])
    expect(toConnectionView(cached, true)).not.toHaveProperty('credentialId')
    expect(JSON.stringify(toConnectionView(cached, true))).not.toContain('evidence')
  })

  it('parses the footer cache request with the credential generation only', () => {
    const request = ConnectionModelsCacheRequestSchema.parse({
      baseUrl: 'https://api.deepseek.com/v1',
      credentialVersion,
      models: ['deepseek-chat'],
      credentialId: 'never'
    })

    expect(request).toEqual({
      baseUrl: 'https://api.deepseek.com/v1',
      credentialVersion,
      models: ['deepseek-chat']
    })
    expect(ConnectionModelsCacheRequestSchema.safeParse({ baseUrl: '', models: [] }).success).toBe(
      false
    )
  })
})

describe('endpoint-reported efforts in the connection record', () => {
  const credentialVersion = 'gen-1'
  const evidence = connectionCatalogEvidence({
    baseUrl: record.baseUrl,
    resolvedBaseUrl: record.resolvedBaseUrl,
    credentialId: record.credentialId,
    credentialVersion
  })
  const cached = {
    ...record,
    credentialVersion,
    modelCatalog: { models: ['deepseek-chat', 'deepseek-reasoner'], evidence }
  }

  it('reads a legacy pre-change record with no efforts anywhere', () => {
    // Seeded with the shape saved before endpoint efforts existed: no
    // credentialVersion, a catalog with models + evidence only.
    const legacyFile = {
      schemaVersion: 1,
      connection: {
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        resolvedBaseUrl: null,
        modelId: 'deepseek-chat',
        credentialId: 'cred-legacy',
        verifiedAt: null,
        modelCatalog: { models: ['deepseek-chat'], evidence: 'evidence-1' }
      }
    }
    const parsed = ConnectionFileSchema.parse(legacyFile)
    expect(parsed.connection?.modelCatalog?.models).toEqual(['deepseek-chat'])
    expect(parsed.connection?.modelCatalog).not.toHaveProperty('efforts')

    const recordWithoutCatalog = { ...record }
    expect(ConnectionRecordSchema.parse(recordWithoutCatalog).modelCatalog).toBeUndefined()
  })

  it('exposes saved efforts in the view only while the catalog is current', () => {
    const withEfforts = {
      ...cached,
      modelCatalog: {
        models: ['deepseek-chat', 'deepseek-reasoner'],
        efforts: { 'deepseek-reasoner': ['low', 'high'] },
        evidence
      }
    }
    expect(toConnectionView(withEfforts, true).modelCatalog?.efforts).toEqual({
      'deepseek-reasoner': ['low', 'high']
    })
    // A stale catalog hides its efforts with its models.
    expect(
      toConnectionView({ ...withEfforts, credentialVersion: 'gen-2' }, true)
    ).not.toHaveProperty('modelCatalog')
    expect(JSON.stringify(toConnectionView(withEfforts, true))).not.toContain('evidence')
  })

  it('bounds the persisted effort map', () => {
    expect(EndpointEffortsSchema.safeParse({ a: ['low'] }).success).toBe(true)
    expect(
      EndpointEffortsSchema.safeParse({
        a: Array.from({ length: 17 }, (_, i) => `e${i}`)
      }).success
    ).toBe(false)
    expect(EndpointEffortsSchema.safeParse({ a: ['x'.repeat(65)] }).success).toBe(false)
    const tooMany: Record<string, string[]> = {}
    for (let i = 0; i <= 1000; i += 1) tooMany[`m${i}`] = ['low']
    expect(EndpointEffortsSchema.safeParse(tooMany).success).toBe(false)
  })

  it('accepts reported efforts on a save draft and a cache request', () => {
    const draft = ConnectionDraftSchema.parse({
      name: 'DeepSeek',
      baseUrl: record.baseUrl,
      modelId: record.modelId,
      models: ['deepseek-chat'],
      modelEfforts: { 'deepseek-chat': ['low'] }
    })
    expect(draft.modelEfforts).toEqual({ 'deepseek-chat': ['low'] })

    const request = ConnectionModelsCacheRequestSchema.parse({
      baseUrl: 'https://api.deepseek.com/v1',
      credentialVersion,
      models: ['deepseek-chat'],
      modelEfforts: { 'deepseek-chat': ['low'] }
    })
    expect(request.modelEfforts).toEqual({ 'deepseek-chat': ['low'] })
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

  it('sanitizes a malformed efforts map instead of failing the whole file', () => {
    // Seeded pre-fix shape: an over-long effort id (and an entry for a model
    // the catalog does not list) reached disk. Load must keep the connection
    // and its models, drop only the bad entries, and warn.
    const { value, warnings } = sanitizeConnectionFile({
      schemaVersion: 1,
      connection: {
        ...record,
        modelCatalog: {
          models: ['deepseek-chat', 'deepseek-reasoner'],
          efforts: {
            'deepseek-chat': ['x'.repeat(65)],
            'deepseek-reasoner': ['low', 'high'],
            'ghost-model': ['low']
          },
          evidence: 'evidence-1'
        }
      }
    })

    const connection = (value as { connection: Record<string, unknown> }).connection
    const catalog = connection['modelCatalog'] as Record<string, unknown>
    expect(catalog['models']).toEqual(['deepseek-chat', 'deepseek-reasoner'])
    expect(catalog['efforts']).toEqual({ 'deepseek-reasoner': ['low', 'high'] })
    expect(warnings.join('\n')).toContain('modelCatalog.efforts')
    // The sanitized file passes the strict schema it previously failed.
    expect(ConnectionFileSchema.safeParse(value).success).toBe(true)
  })

  it('drops a wholly malformed efforts map and keeps the catalog models', () => {
    const { value, warnings } = sanitizeConnectionFile({
      schemaVersion: 1,
      connection: {
        ...record,
        modelCatalog: {
          models: ['deepseek-chat'],
          efforts: { 'deepseek-chat': 'low' },
          evidence: 'evidence-1'
        }
      }
    })

    const connection = (value as { connection: Record<string, unknown> }).connection
    const catalog = connection['modelCatalog'] as Record<string, unknown>
    expect(catalog).not.toHaveProperty('efforts')
    expect(catalog['models']).toEqual(['deepseek-chat'])
    expect(warnings.join('\n')).toContain('modelCatalog.efforts')
    expect(ConnectionFileSchema.safeParse(value).success).toBe(true)
  })
})
