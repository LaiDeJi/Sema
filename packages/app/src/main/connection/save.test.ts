import { describe, expect, it } from 'vitest'
import {
  connectionCatalogEvidence,
  type ConnectionDraft,
  type ConnectionRecord
} from '@sema/shared'
import {
  fingerprintHeaders,
  fingerprintSecret,
  saveConnection,
  type ConnectionSaveDeps,
  type ProbeEvidence,
  type SecretStore
} from './save'

class FakeSecrets implements SecretStore {
  readonly values = new Map<string, string>()
  available = true

  constructor(private readonly log: string[]) {}

  async isAvailable(): Promise<boolean> {
    return Promise.resolve(this.available)
  }

  async read(id: string): Promise<string | null> {
    return Promise.resolve(this.values.get(id) ?? null)
  }

  async write(id: string, secret: string): Promise<void> {
    if (!this.available) return Promise.reject(new Error('keychain unavailable'))
    this.log.push(`write:${id}`)
    this.values.set(id, secret)
    return Promise.resolve()
  }

  async remove(id: string): Promise<void> {
    this.log.push(`remove:${id}`)
    this.values.delete(id)
    return Promise.resolve()
  }
}

const existing: ConnectionRecord = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  resolvedBaseUrl: 'https://api.deepseek.com',
  modelId: 'deepseek-chat',
  credentialId: 'cred-old',
  verifiedAt: '2026-11-20T08:00:00.000Z'
}

const NOW = '2026-11-21T09:00:00.000Z'

function setup(options: {
  record?: ConnectionRecord | null
  key?: string
  writeFails?: boolean
  evidence?: ProbeEvidence | null
}) {
  const operations: string[] = []
  const secrets = new FakeSecrets(operations)
  if (options.key) secrets.values.set('cred-old', options.key)
  const state = { record: options.record === undefined ? existing : options.record }
  const deps: ConnectionSaveDeps = {
    loadRecord: () => Promise.resolve(state.record),
    writeRecord: (record) => {
      operations.push('commit')
      if (options.writeFails) return Promise.reject(new Error('disk full'))
      state.record = record
      return Promise.resolve()
    },
    secrets,
    newCredentialId: () => 'cred-new',
    now: () => NOW,
    probeEvidence: () => options.evidence ?? null
  }
  return { deps, secrets, state, operations }
}

const baseDraft: ConnectionDraft = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  modelId: 'deepseek-chat'
}

describe('connection save and credential lifecycle', () => {
  it('a cross-origin change writes the new secret, commits, then deletes the old one', async () => {
    const env = setup({ key: 'sk-old' })

    const record = await saveConnection(
      {
        name: 'OpenAI',
        baseUrl: 'https://api.openai.com/v1',
        modelId: 'gpt-5',
        apiKey: 'sk-new'
      },
      env.deps
    )

    expect(record.credentialId).toBe('cred-new')
    expect(env.secrets.values.get('cred-new')).toBe('sk-new')
    expect(env.secrets.values.has('cred-old')).toBe(false)
    expect(env.operations).toEqual(['write:cred-new', 'commit', 'remove:cred-old'])
    expect(record).not.toHaveProperty('apiKey')
  })

  it('same-origin key rotation keeps the credential id and replaces the secret', async () => {
    const env = setup({ key: 'sk-old' })

    const record = await saveConnection(
      { ...baseDraft, baseUrl: 'https://api.deepseek.com/v2', apiKey: 'sk-rotated' },
      env.deps
    )

    expect(record.credentialId).toBe('cred-old')
    expect(env.secrets.values.get('cred-old')).toBe('sk-rotated')
    expect(env.operations).toEqual(['write:cred-old', 'commit'])
  })

  it('never sends the old key to a new origin: missing key blocks the save', async () => {
    const env = setup({ key: 'sk-old' })

    await expect(
      saveConnection(
        { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', modelId: 'gpt-5' },
        env.deps
      )
    ).rejects.toMatchObject({ code: 'missing-key', field: 'apiKey' })
    expect(env.operations).toEqual([])
    expect(env.secrets.values.get('cred-old')).toBe('sk-old')
  })

  it('refuses a remote key when safeStorage is unavailable, with no plaintext fallback', async () => {
    const env = setup({ record: null })
    env.secrets.available = false

    await expect(
      saveConnection(
        { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', modelId: 'gpt-5', apiKey: 'sk' },
        env.deps
      )
    ).rejects.toMatchObject({ code: 'key-unavailable', field: 'apiKey' })
    expect(env.operations).toEqual([])
    expect(env.secrets.values.size).toBe(0)
  })

  it('allows a keyless local connection without safeStorage', async () => {
    const env = setup({ record: null })
    env.secrets.available = false

    const record = await saveConnection(
      {
        name: 'Ollama',
        baseUrl: 'http://localhost:11434/v1',
        modelId: 'llama3.2:3b'
      },
      env.deps
    )

    expect(record.credentialId).toBe('cred-new')
    expect(record.verifiedAt).toBeNull()
    expect(env.operations).toEqual(['commit'])
    expect(env.secrets.values.size).toBe(0)
  })

  it('rolls back a new secret when the cross-origin commit fails', async () => {
    const env = setup({ key: 'sk-old', writeFails: true })

    await expect(
      saveConnection(
        {
          name: 'OpenAI',
          baseUrl: 'https://api.openai.com/v1',
          modelId: 'gpt-5',
          apiKey: 'sk-new'
        },
        env.deps
      )
    ).rejects.toThrow('disk full')

    expect(env.operations).toEqual(['write:cred-new', 'commit', 'remove:cred-new'])
    expect(env.secrets.values.get('cred-old')).toBe('sk-old')
    expect(env.secrets.values.has('cred-new')).toBe(false)
    expect(env.state.record).toBe(existing)
  })

  it('a name-only change keeps the verification stamp and resolved endpoint', async () => {
    const env = setup({ key: 'sk-old' })

    const record = await saveConnection({ ...baseDraft, name: 'My DeepSeek' }, env.deps)

    expect(record.verifiedAt).toBe(existing.verifiedAt)
    expect(record.resolvedBaseUrl).toBe(existing.resolvedBaseUrl)
  })

  it('a model change clears the stamp but keeps the resolved endpoint', async () => {
    const env = setup({ key: 'sk-old' })

    const record = await saveConnection({ ...baseDraft, modelId: 'deepseek-reasoner' }, env.deps)

    expect(record.verifiedAt).toBeNull()
    expect(record.resolvedBaseUrl).toBe(existing.resolvedBaseUrl)
  })

  it('persists a fetched model list and keeps it across a name-only save', async () => {
    const env = setup({ record: null })
    const first = await saveConnection(
      {
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        modelId: 'deepseek-chat',
        apiKey: 'sk-new',
        models: ['deepseek-chat', 'deepseek-reasoner']
      },
      env.deps
    )
    expect(first.modelCatalog?.models).toEqual(['deepseek-chat', 'deepseek-reasoner'])

    const renamed = await saveConnection({ ...baseDraft, name: 'My DeepSeek' }, env.deps)

    expect(renamed.modelCatalog).toEqual(first.modelCatalog)
    expect(env.state.record?.modelCatalog).toEqual(first.modelCatalog)
  })

  it('persists a fresh probe’s reported efforts beside its models, sanitized to them', async () => {
    const env = setup({ record: null })

    const record = await saveConnection(
      {
        name: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        modelId: 'openai/gpt-5',
        apiKey: 'sk-new',
        models: ['openai/gpt-5', 'deepseek/deepseek-chat'],
        modelEfforts: {
          'openai/gpt-5': ['low', 'default', 'medium', 'medium'],
          'not-returned': ['high']
        }
      },
      env.deps
    )

    expect(record.modelCatalog?.models).toEqual(['openai/gpt-5', 'deepseek/deepseek-chat'])
    expect(record.modelCatalog?.efforts).toEqual({ 'openai/gpt-5': ['low', 'medium'] })
  })

  it('keeps reported efforts across a name-only save and drops them with a stale catalog', async () => {
    const cached = {
      ...existing,
      credentialVersion: 'gen-old',
      modelCatalog: {
        models: ['deepseek-chat'],
        efforts: { 'deepseek-chat': ['low'] },
        evidence: connectionCatalogEvidence({ ...existing, credentialVersion: 'gen-old' })
      }
    }
    const env = setup({ record: cached, key: 'sk-old' })

    const renamed = await saveConnection({ ...baseDraft, name: 'My DeepSeek' }, env.deps)
    expect(renamed.modelCatalog?.efforts).toEqual({ 'deepseek-chat': ['low'] })

    const rotated = await saveConnection({ ...baseDraft, apiKey: 'sk-rotated' }, env.deps)
    expect(rotated.modelCatalog).toBeUndefined()
  })

  it('ignores reported efforts sent without fresh models', async () => {
    const env = setup({ record: null })

    const record = await saveConnection(
      {
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        modelId: 'deepseek-chat',
        apiKey: 'sk-new',
        modelEfforts: { 'deepseek-chat': ['low'] }
      },
      env.deps
    )

    expect(record.modelCatalog).toBeUndefined()
  })

  it('drops the cached list when the key or advanced data changes', async () => {
    const cached = {
      ...existing,
      credentialVersion: 'gen-old',
      modelCatalog: {
        models: ['deepseek-chat'],
        evidence: connectionCatalogEvidence({
          ...existing,
          credentialVersion: 'gen-old'
        })
      }
    }
    const keyEnv = setup({ record: cached, key: 'sk-old' })
    const rotated = await saveConnection({ ...baseDraft, apiKey: 'sk-rotated' }, keyEnv.deps)
    expect(rotated.modelCatalog).toBeUndefined()
    expect(rotated.credentialVersion).not.toBe('gen-old')

    const headerEnv = setup({ record: cached, key: 'sk-old' })
    const withHeaders = await saveConnection(
      { ...baseDraft, headers: { 'x-tenant': 'sema' } },
      headerEnv.deps
    )
    expect(withHeaders.modelCatalog).toBeUndefined()

    const bodyEnv = setup({ record: cached, key: 'sk-old' })
    const withBody = await saveConnection(
      { ...baseDraft, requestBody: { temperature: 0.2 } },
      bodyEnv.deps
    )
    expect(withBody.modelCatalog).toBeUndefined()
  })

  it('replaces a cached list only with the models from this save', async () => {
    const cached = {
      ...existing,
      credentialVersion: 'gen-old',
      modelCatalog: {
        models: ['old-model'],
        evidence: connectionCatalogEvidence({
          ...existing,
          credentialVersion: 'gen-old'
        })
      }
    }
    const env = setup({ record: cached, key: 'sk-old' })

    const record = await saveConnection({ ...baseDraft, models: ['new-model'] }, env.deps)

    expect(record.modelCatalog?.models).toEqual(['new-model'])
  })

  it('gives a legacy record a generation token on its first ordinary save', async () => {
    const env = setup({ key: 'sk-old' })

    const record = await saveConnection({ ...baseDraft, name: 'My DeepSeek' }, env.deps)

    expect(record.credentialVersion).toBeTruthy()
    expect(record.credentialVersion).not.toBe('gen-old')
    expect(JSON.stringify(record)).not.toContain('sk-old')
  })

  it('persists a fresh probe stamp and the /v1 alternate from matching evidence', async () => {
    const env = setup({
      record: null,
      evidence: {
        baseUrl: 'https://api.deepseek.com',
        keyFingerprint: fingerprintSecret('sk-new'),
        headersFingerprint: fingerprintHeaders(undefined),
        resolvedBaseUrl: 'https://api.deepseek.com/v1',
        modelCount: 2
      }
    })

    const record = await saveConnection(
      {
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com',
        modelId: 'deepseek-chat',
        apiKey: 'sk-new'
      },
      env.deps
    )

    expect(record.verifiedAt).toBe(NOW)
    expect(record.resolvedBaseUrl).toBe('https://api.deepseek.com/v1')
  })

  it('does not borrow verification evidence from a different key', async () => {
    const env = setup({
      record: null,
      evidence: {
        baseUrl: 'https://api.deepseek.com',
        keyFingerprint: fingerprintSecret('sk-other'),
        headersFingerprint: fingerprintHeaders(undefined),
        resolvedBaseUrl: 'https://api.deepseek.com/v1',
        modelCount: 2
      }
    })

    const record = await saveConnection(
      {
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com',
        modelId: 'deepseek-chat',
        apiKey: 'sk-new'
      },
      env.deps
    )

    expect(record.verifiedAt).toBeNull()
    expect(record.resolvedBaseUrl).toBeNull()
  })

  it('rejects an endpoint path instead of saving it', async () => {
    const env = setup({ key: 'sk-old' })

    await expect(
      saveConnection({ ...baseDraft, baseUrl: 'https://api.deepseek.com/v1/models' }, env.deps)
    ).rejects.toMatchObject({ code: 'invalid-url', field: 'baseUrl' })
  })

  it('rejects advanced headers the app owns', async () => {
    const env = setup({ key: 'sk-old' })

    await expect(
      saveConnection({ ...baseDraft, headers: { Authorization: 'Bearer nope' } }, env.deps)
    ).rejects.toMatchObject({ code: 'advanced', field: 'headers' })
    expect(env.operations).toEqual([])
  })

  it('rejects a reserved request-body key', async () => {
    const env = setup({ key: 'sk-old' })

    await expect(
      saveConnection({ ...baseDraft, requestBody: { temperature: 0.2, messages: [] } }, env.deps)
    ).rejects.toMatchObject({ code: 'advanced', field: 'requestBody' })
    expect(env.operations).toEqual([])
  })

  it('stores advanced data as plain record fields', async () => {
    const env = setup({ key: 'sk-old' })

    const record = await saveConnection(
      {
        ...baseDraft,
        headers: { 'X-Tenant': 'sema' },
        requestBody: { top_k: 20 },
        providerOptions: { reasoningEffort: 'low' },
        quirks: 'json-object'
      },
      env.deps
    )

    expect(record.headers).toEqual({ 'X-Tenant': 'sema' })
    expect(record.requestBody).toEqual({ top_k: 20 })
    expect(record.providerOptions).toEqual({ reasoningEffort: 'low' })
    expect(record.quirks).toBe('json-object')
    expect(record).not.toHaveProperty('apiKey')
  })

  it('clears the stamp on every non-name advanced change, even with prior probe evidence', async () => {
    for (const change of [
      { headers: { 'X-Tenant': 'new' } },
      { requestBody: { temperature: 0.2 } },
      { providerOptions: { reasoningEffort: 'low' } },
      { quirks: 'json-object' as const }
    ]) {
      const env = setup({
        key: 'sk-old',
        evidence: {
          baseUrl: 'https://api.deepseek.com/v1',
          keyFingerprint: fingerprintSecret('sk-old'),
          headersFingerprint: fingerprintHeaders(undefined),
          resolvedBaseUrl: null,
          modelCount: 2
        }
      })

      const record = await saveConnection({ ...baseDraft, ...change }, env.deps)
      expect(record.verifiedAt).toBeNull()
    }
  })

  it('stamps from a fresh probe that used the same extra headers', async () => {
    const env = setup({
      key: 'sk-old',
      evidence: {
        baseUrl: 'https://api.deepseek.com/v1',
        keyFingerprint: fingerprintSecret('sk-old'),
        headersFingerprint: fingerprintHeaders({ 'X-Tenant': 'sema' }),
        resolvedBaseUrl: null,
        modelCount: 2
      }
    })

    const record = await saveConnection({ ...baseDraft, headers: { 'X-Tenant': 'sema' } }, env.deps)
    expect(record.verifiedAt).toBe(NOW)
  })

  it('does not borrow evidence from a probe with different extra headers', async () => {
    const env = setup({
      key: 'sk-old',
      evidence: {
        baseUrl: 'https://api.deepseek.com/v1',
        keyFingerprint: fingerprintSecret('sk-old'),
        headersFingerprint: fingerprintHeaders({ 'X-Tenant': 'old' }),
        resolvedBaseUrl: null,
        modelCount: 2
      }
    })

    const record = await saveConnection({ ...baseDraft, headers: { 'X-Tenant': 'new' } }, env.deps)
    expect(record.verifiedAt).toBeNull()
  })

  it('clears the stamp on a base URL or key change without fresh evidence', async () => {
    const crossOrigin = setup({ key: 'sk-old' })
    const moved = await saveConnection(
      {
        name: 'OpenAI',
        baseUrl: 'https://api.openai.com/v1',
        modelId: 'gpt-5',
        apiKey: 'sk-new'
      },
      crossOrigin.deps
    )
    expect(moved.verifiedAt).toBeNull()

    const rotated = setup({ key: 'sk-old' })
    const sameOrigin = await saveConnection({ ...baseDraft, apiKey: 'sk-rotated' }, rotated.deps)
    expect(sameOrigin.verifiedAt).toBeNull()
  })
})
