import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { connectionCatalogEvidence, toConnectionView, type ConnectionRecord } from '@sema/shared'
import { createConnectionStore } from './connections-store'

const tempDirs: string[] = []

async function storeAtTemp() {
  const dir = await mkdtemp(join(tmpdir(), 'sema-connection-'))
  tempDirs.push(dir)
  const file = join(dir, 'connections.json')
  return { dir, file, store: createConnectionStore(file) }
}

const record: ConnectionRecord = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  resolvedBaseUrl: null,
  modelId: 'deepseek-chat',
  credentialId: 'cred-1',
  verifiedAt: null
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('connections store', () => {
  it('round-trips one record with no secret and no extra keys', async () => {
    const { store, file } = await storeAtTemp()

    await store.save(record)

    expect(await store.load()).toEqual({ connection: record, warnings: [] })
    const raw = await readFile(file, 'utf8')
    expect(raw).toContain('"schemaVersion": 1')
    expect(raw).not.toContain('apiKey')
  })

  it('round-trips the non-secret model catalog', async () => {
    const { store } = await storeAtTemp()
    const evidence = connectionCatalogEvidence({
      baseUrl: record.baseUrl,
      resolvedBaseUrl: record.resolvedBaseUrl,
      credentialId: record.credentialId,
      credentialVersion: 'gen-1'
    })
    const cached: ConnectionRecord = {
      ...record,
      credentialVersion: 'gen-1',
      modelCatalog: {
        models: ['deepseek-chat', 'deepseek-reasoner'],
        evidence
      }
    }

    await store.save(cached)

    const loaded = await store.load()
    expect(loaded.connection).toEqual(cached)
    expect(toConnectionView(loaded.connection!, true).modelCatalog?.models).toEqual([
      'deepseek-chat',
      'deepseek-reasoner'
    ])
  })

  it('drops unknown keys on load and reports a warning for each', async () => {
    const { store, file } = await storeAtTemp()
    await store.save(record)
    const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>
    raw['activeId'] = 'cred-1'
    const connection = raw['connection'] as Record<string, unknown>
    connection['presetId'] = 'deepseek'
    await writeFile(file, JSON.stringify(raw), 'utf8')
    const warnings: string[] = []

    const loaded = await createConnectionStore(file, (warning) => warnings.push(warning)).load()

    expect(loaded.connection).toEqual(record)
    expect(warnings).toHaveLength(2)
    expect(warnings.join('\n')).toContain('activeId')
    expect(warnings.join('\n')).toContain('connection.presetId')
  })

  it('backs up a corrupt file and treats it as no connection', async () => {
    const { store, file } = await storeAtTemp()
    await writeFile(file, '{ not json', 'utf8')

    expect((await store.load()).connection).toBeNull()
    expect(await readFile(`${file}.bak`, 'utf8')).toBe('{ not json')
  })
})
