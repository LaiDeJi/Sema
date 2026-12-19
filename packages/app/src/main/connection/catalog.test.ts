import { describe, expect, it } from 'vitest'
import {
  connectionCatalogIsCurrent,
  connectionRecordCatalogEvidence,
  type ConnectionRecord,
  type ProbeResult
} from '@sema/shared'
import {
  catalogRecordWithModels,
  syncConnectionCatalog,
  type ConnectionCatalogDeps,
  type ConnectionCatalogSecretStore
} from './catalog'
import { upgradeConnectionRecord } from './upgrade'

const legacy: ConnectionRecord = {
  name: 'opencode Go',
  baseUrl: 'https://opencode.ai/inference/go/openai/v1',
  resolvedBaseUrl: null,
  modelId: 'hy4-flash-free',
  credentialId: 'cred-legacy',
  credentialVersion: 'gen-1',
  verifiedAt: '2026-11-26T10:41:18.942Z'
}

class FakeSecrets implements ConnectionCatalogSecretStore {
  constructor(readonly key: string | null) {}

  read(): Promise<string | null> {
    return Promise.resolve(this.key)
  }
}

function setup(options: { record?: ConnectionRecord; key?: string | null; probes: ProbeResult[] }) {
  const operations: string[] = []
  const record = options.record ?? legacy
  const probes = [...options.probes]
  const deps: ConnectionCatalogDeps = {
    writeRecord: (next) => {
      operations.push('commit')
      state.record = next
      return Promise.resolve()
    },
    secrets: new FakeSecrets(options.key === undefined ? 'sk-stored' : options.key),
    probe: () => {
      operations.push('probe')
      const result = probes.shift()
      if (!result) throw new Error('unexpected probe')
      return Promise.resolve(result)
    }
  }
  const state = { record }
  return { deps, state, operations }
}

describe('catalog cache write (connection:cacheModels persistence)', () => {
  it('persists the probed models with their sanitized efforts under the record evidence', () => {
    const updated = catalogRecordWithModels(legacy, ['hy4-flash-free', 'hy4-pro'], {
      'hy4-pro': ['none', 'default', 'low', 'low'],
      'not-returned': ['high'],
      'hy4-flash-free': ['x'.repeat(65)]
    })

    expect(updated?.modelCatalog?.models).toEqual(['hy4-flash-free', 'hy4-pro'])
    expect(updated?.modelCatalog?.efforts).toEqual({ 'hy4-pro': ['none', 'low'] })
    expect(updated?.modelCatalog?.evidence).toBe(connectionRecordCatalogEvidence(legacy))
    expect(connectionCatalogIsCurrent(updated!)).toBe(true)
  })

  it('replaces an older efforts map with none when the probe reported none', () => {
    const withEfforts: ConnectionRecord = {
      ...legacy,
      modelCatalog: {
        models: ['hy4-flash-free'],
        efforts: { 'hy4-flash-free': ['low'] },
        evidence: connectionRecordCatalogEvidence(legacy)
      }
    }

    const updated = catalogRecordWithModels(withEfforts, ['hy4-flash-free'])

    expect(updated?.modelCatalog?.models).toEqual(['hy4-flash-free'])
    expect(updated?.modelCatalog).not.toHaveProperty('efforts')
  })

  it('rejects a write with no surviving models', () => {
    expect(catalogRecordWithModels(legacy, [])).toBeNull()
    expect(catalogRecordWithModels(legacy, [' ', ''])).toBeNull()
  })
})

describe('connection catalog sync', () => {
  it('probes with the stored key and commits the non-secret list', async () => {
    const env = setup({
      probes: [{ kind: 'ok', models: ['hy4-flash-free', 'hy4-pro'], resolvedBaseUrl: null }]
    })

    const result = await syncConnectionCatalog(env.state.record, env.deps)

    expect(env.operations).toEqual(['probe', 'commit'])
    expect(result.changed).toBe(true)
    expect(result.probe?.kind).toBe('ok')
    expect(result.record.modelCatalog?.models).toEqual(['hy4-flash-free', 'hy4-pro'])
    expect(connectionCatalogIsCurrent(result.record)).toBe(true)
    expect(JSON.stringify(result.record)).not.toContain('sk-stored')
  })

  it('persists endpoint-reported efforts beside the catalog models, sanitized to them', async () => {
    const env = setup({
      probes: [
        {
          kind: 'ok',
          models: ['hy4-flash-free', 'hy4-pro'],
          resolvedBaseUrl: null,
          efforts: {
            'hy4-pro': ['none', 'default', 'low', 'low', 'high'],
            'not-returned': ['high'],
            'hy4-flash-free': 'low' as unknown as string[]
          }
        }
      ]
    })

    const result = await syncConnectionCatalog(env.state.record, env.deps)

    expect(result.record.modelCatalog?.efforts).toEqual({ 'hy4-pro': ['none', 'low', 'high'] })
    expect(connectionCatalogIsCurrent(result.record)).toBe(true)
  })

  it('a forced refresh without reported efforts replaces the older map with none', async () => {
    const withEfforts: ConnectionRecord = {
      ...legacy,
      modelCatalog: {
        models: ['hy4-flash-free'],
        efforts: { 'hy4-flash-free': ['low'] },
        evidence: connectionRecordCatalogEvidence(legacy)
      }
    }
    const env = setup({
      record: withEfforts,
      probes: [{ kind: 'ok', models: ['hy4-flash-free'], resolvedBaseUrl: null }]
    })

    const forced = await syncConnectionCatalog(withEfforts, env.deps, { force: true })

    expect(forced.changed).toBe(true)
    expect(forced.record.modelCatalog?.models).toEqual(['hy4-flash-free'])
    expect(forced.record.modelCatalog).not.toHaveProperty('efforts')
  })

  it('does not probe or write again when the catalog is current', async () => {
    const env = setup({
      probes: [{ kind: 'ok', models: ['hy4-flash-free'], resolvedBaseUrl: null }]
    })
    const first = await syncConnectionCatalog(env.state.record, env.deps)
    env.operations.length = 0

    const second = await syncConnectionCatalog(first.record, env.deps)

    expect(second.changed).toBe(false)
    expect(second.probe).toBeNull()
    expect(second.record).toEqual(first.record)
    expect(env.operations).toEqual([])
  })

  it('force-probes and rewrites even when the catalog is current', async () => {
    const env = setup({
      probes: [
        { kind: 'ok', models: ['hy4-flash-free'], resolvedBaseUrl: null },
        {
          kind: 'ok',
          models: ['hy4-flash-free', 'hy4-pro'],
          resolvedBaseUrl: 'https://opencode.ai/inference/go/openai/v1'
        }
      ]
    })
    const first = await syncConnectionCatalog(env.state.record, env.deps)
    env.operations.length = 0

    const forced = await syncConnectionCatalog(first.record, env.deps, { force: true })

    expect(env.operations).toEqual(['probe', 'commit'])
    expect(forced.changed).toBe(true)
    expect(forced.probe?.kind).toBe('ok')
    expect(forced.record.modelCatalog?.models).toEqual(['hy4-flash-free', 'hy4-pro'])
    // The forced probe keeps the /v1 alternate it proved, like 测试连接…
    expect(forced.record.resolvedBaseUrl).toBe('https://opencode.ai/inference/go/openai/v1')
    // …and never restamps verification: a catalog sync is not a verify.
    expect(forced.record.verifiedAt).toBe(first.record.verifiedAt)
    expect(connectionCatalogIsCurrent(forced.record)).toBe(true)
  })

  it('a failed forced probe leaves a current record untouched', async () => {
    const env = setup({
      probes: [
        { kind: 'ok', models: ['hy4-flash-free'], resolvedBaseUrl: null },
        { kind: 'unreachable' }
      ]
    })
    const first = await syncConnectionCatalog(env.state.record, env.deps)
    env.operations.length = 0

    const forced = await syncConnectionCatalog(first.record, env.deps, { force: true })

    expect(env.operations).toEqual(['probe'])
    expect(forced.changed).toBe(false)
    expect(forced.probe).toEqual({ kind: 'unreachable' })
    expect(forced.record).toEqual(first.record)
  })

  it('a forced refresh does not call a remote endpoint without its key', async () => {
    const current: ConnectionRecord = {
      ...legacy,
      modelCatalog: {
        models: ['hy4-flash-free'],
        evidence: connectionRecordCatalogEvidence(legacy)
      }
    }
    const env = setup({
      record: current,
      key: null,
      probes: [{ kind: 'ok', models: ['never'], resolvedBaseUrl: null }]
    })
    expect(connectionCatalogIsCurrent(current)).toBe(true)

    const forced = await syncConnectionCatalog(current, env.deps, { force: true })

    expect(forced.probe).toEqual({ kind: 'missing-key' })
    expect(forced.changed).toBe(false)
    expect(forced.record).toEqual(current)
    expect(env.operations).toEqual([])
  })

  it('keeps a failed probe retryable and leaves the record untouched', async () => {
    const env = setup({
      probes: [
        { kind: 'auth', status: 401 },
        { kind: 'unreachable' },
        { kind: 'ok', models: ['hy4-flash-free'], resolvedBaseUrl: null }
      ]
    })
    const before = env.state.record

    const denied = await syncConnectionCatalog(env.state.record, env.deps)
    expect(denied.probe).toEqual({ kind: 'auth', status: 401 })
    expect(denied.changed).toBe(false)
    expect(env.state.record).toEqual(before)

    const offline = await syncConnectionCatalog(env.state.record, env.deps)
    expect(offline.probe).toEqual({ kind: 'unreachable' })
    expect(offline.changed).toBe(false)
    expect(env.state.record).toEqual(before)
    expect(env.operations).toEqual(['probe', 'probe'])

    const recovered = await syncConnectionCatalog(env.state.record, env.deps)
    expect(recovered.changed).toBe(true)
    expect(recovered.record.modelCatalog?.models).toEqual(['hy4-flash-free'])
    expect(env.operations).toEqual(['probe', 'probe', 'probe', 'commit'])
  })

  it('replaces a catalog whose evidence no longer matches the connection', async () => {
    const env = setup({
      probes: [
        { kind: 'ok', models: ['old-model'], resolvedBaseUrl: null },
        { kind: 'ok', models: ['new-model'], resolvedBaseUrl: null }
      ]
    })
    const first = await syncConnectionCatalog(env.state.record, env.deps)
    const changed = { ...first.record, headers: { 'x-tenant': 'sema' } }

    const refreshed = await syncConnectionCatalog(changed, env.deps)

    expect(refreshed.changed).toBe(true)
    expect(refreshed.record.modelCatalog?.models).toEqual(['new-model'])
    expect(connectionCatalogIsCurrent(refreshed.record)).toBe(true)
    expect(refreshed.record.modelCatalog?.evidence).not.toBe(first.record.modelCatalog?.evidence)
  })

  it('does not call an endpoint without its remote key', async () => {
    const env = setup({
      key: null,
      probes: [{ kind: 'ok', models: ['never'], resolvedBaseUrl: null }]
    })

    const result = await syncConnectionCatalog(env.state.record, env.deps)

    expect(result.probe).toEqual({ kind: 'missing-key' })
    expect(result.changed).toBe(false)
    expect(env.operations).toEqual([])
  })

  it('probes a local endpoint without a key', async () => {
    const local: ConnectionRecord = {
      ...legacy,
      name: 'Ollama',
      baseUrl: 'http://localhost:11434/v1',
      credentialId: 'cred-local'
    }
    const env = setup({
      record: local,
      key: null,
      probes: [{ kind: 'ok', models: ['llama3.2'], resolvedBaseUrl: null }]
    })

    const result = await syncConnectionCatalog(local, env.deps)

    expect(result.changed).toBe(true)
    expect(result.record.modelCatalog?.models).toEqual(['llama3.2'])
  })

  it('upgrades a legacy record, retries a failed backfill, and drops its pre-token list', async () => {
    const { credentialVersion: _ignored, ...withoutVersion } = legacy
    void _ignored
    const operations: string[] = []
    const staleLegacy: ConnectionRecord = {
      ...withoutVersion,
      modelCatalog: { models: ['pre-token-model'], evidence: 'stale-evidence' }
    }
    const state = { record: staleLegacy }
    const upgraded = await upgradeConnectionRecord({
      loadRecord: () => Promise.resolve(state.record),
      writeRecord: (next) => {
        operations.push('upgrade')
        state.record = next
        return Promise.resolve()
      },
      newCredentialVersion: () => 'gen-new'
    })
    const env = setup({
      record: upgraded.record!,
      probes: [
        { kind: 'auth', status: 401 },
        {
          kind: 'ok',
          models: ['hy4-flash-free'],
          resolvedBaseUrl: 'https://opencode.ai/inference/go/openai/v1'
        }
      ]
    })

    expect(upgraded.record?.credentialVersion).toBe('gen-new')
    expect(upgraded.record).not.toHaveProperty('modelCatalog')
    expect(operations).toEqual(['upgrade'])

    const denied = await syncConnectionCatalog(upgraded.record!, env.deps)
    expect(denied.probe).toEqual({ kind: 'auth', status: 401 })
    expect(denied.changed).toBe(false)
    expect(env.state.record).not.toHaveProperty('modelCatalog')

    const result = await syncConnectionCatalog(env.state.record, env.deps)
    expect(result.changed).toBe(true)
    expect(result.record.credentialVersion).toBe('gen-new')
    expect(result.record.modelCatalog?.models).toEqual(['hy4-flash-free'])
    expect(result.record.resolvedBaseUrl).toBe('https://opencode.ai/inference/go/openai/v1')
    expect(connectionCatalogIsCurrent(result.record)).toBe(true)
  })
})
