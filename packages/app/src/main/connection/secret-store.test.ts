import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createSafeStorageSecretStore, type SafeStorageAdapter } from './secret-store'

const tempDirs: string[] = []

async function secretStore(adapter: SafeStorageAdapter) {
  const dir = await mkdtemp(join(tmpdir(), 'sema-secret-'))
  tempDirs.push(dir)
  return {
    dir,
    file: join(dir, 'connection-secrets.json'),
    store: createSafeStorageSecretStore(join(dir, 'connection-secrets.json'), adapter)
  }
}

const reversibleAdapter: SafeStorageAdapter = {
  isAvailable: () => true,
  encryptString: (value) => Buffer.from([...value].reverse().join(''), 'utf8'),
  decryptString: (value) => [...value.toString('utf8')].reverse().join('')
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('safeStorage secret store', () => {
  it('stores ciphertext under connection:<credentialId> and reads it back', async () => {
    const { store, file } = await secretStore(reversibleAdapter)

    await store.write('cred-1', 'sk-secret-value')

    expect(await store.read('cred-1')).toBe('sk-secret-value')
    const raw = await readFile(file, 'utf8')
    expect(raw).toContain('"connection:cred-1"')
    expect(raw).not.toContain('sk-secret-value')
  })

  it('removes one credential without touching the others', async () => {
    const { store } = await secretStore(reversibleAdapter)
    await store.write('cred-1', 'sk-one')
    await store.write('cred-2', 'sk-two')

    await store.remove('cred-1')

    expect(await store.read('cred-1')).toBeNull()
    expect(await store.read('cred-2')).toBe('sk-two')
  })

  it('has no plaintext fallback when safeStorage is unavailable', async () => {
    const unavailable = { ...reversibleAdapter, isAvailable: () => false }
    const { store, file } = await secretStore(unavailable)

    expect(await store.isAvailable()).toBe(false)
    expect(await store.read('cred-1')).toBeNull()
    await expect(store.write('cred-1', 'sk-secret')).rejects.toThrow('safeStorage unavailable')
    await expect(readFile(file, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
