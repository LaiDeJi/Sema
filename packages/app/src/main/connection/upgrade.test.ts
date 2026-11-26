import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { connectionCatalogEvidence, type ConnectionRecord } from '@sema/shared'
import { createConnectionStore } from './connections-store'
import { upgradeConnectionRecord, type ConnectionUpgradeDeps } from './upgrade'

const tempDirs: string[] = []

const legacy: ConnectionRecord = {
  name: 'opencode Go',
  baseUrl: 'https://opencode.ai/inference/go/openai/v1',
  resolvedBaseUrl: null,
  modelId: 'hy4-flash-free',
  credentialId: 'cred-legacy',
  verifiedAt: '2026-11-26T10:41:18.942Z'
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function setup(record: ConnectionRecord | null = legacy) {
  const operations: string[] = []
  const state = { record }
  const deps: ConnectionUpgradeDeps = {
    loadRecord: () => Promise.resolve(state.record),
    writeRecord: (next) => {
      operations.push('commit')
      state.record = next
      return Promise.resolve()
    },
    newCredentialVersion: () => 'gen-1'
  }
  return { deps, state, operations }
}

describe('legacy connection upgrade', () => {
  it('adds a non-secret generation token and writes once', async () => {
    const env = setup()

    const first = await upgradeConnectionRecord(env.deps)

    expect(first).toEqual({
      record: { ...legacy, credentialVersion: 'gen-1' },
      upgraded: true
    })
    expect(env.operations).toEqual(['commit'])
    expect(first.record).not.toHaveProperty('apiKey')
    expect(JSON.stringify(first.record)).not.toContain('sk-')

    const second = await upgradeConnectionRecord(env.deps)
    expect(second).toEqual({ record: first.record, upgraded: false })
    expect(env.operations).toEqual(['commit'])
  })

  it('drops a catalog saved before the generation token existed', async () => {
    const stale: ConnectionRecord = {
      ...legacy,
      modelCatalog: {
        models: ['old-model'],
        evidence: connectionCatalogEvidence({
          ...legacy,
          credentialVersion: null
        })
      }
    }
    const env = setup(stale)

    const { record, upgraded } = await upgradeConnectionRecord(env.deps)

    expect(upgraded).toBe(true)
    expect(record?.credentialVersion).toBe('gen-1')
    expect(record).not.toHaveProperty('modelCatalog')
  })

  it('commits through the real atomic store without plaintext secrets', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sema-connection-upgrade-'))
    tempDirs.push(dir)
    const file = join(dir, 'connections.json')
    const store = createConnectionStore(file)
    await store.save(legacy)

    const { record } = await upgradeConnectionRecord({
      loadRecord: async () => (await store.load()).connection,
      writeRecord: (next) => store.save(next),
      newCredentialVersion: () => 'gen-real'
    })

    expect(record?.credentialVersion).toBe('gen-real')
    const raw = await readFile(file, 'utf8')
    expect(raw).toContain('"credentialVersion": "gen-real"')
    expect(raw).not.toContain('apiKey')
    expect(raw).not.toContain('sk-')
  })
})
