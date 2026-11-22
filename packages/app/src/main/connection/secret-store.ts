import { readFile } from 'node:fs/promises'
import { writeFileAtomic } from './atomic-write'
import type { SecretStore } from './save'

export interface SafeStorageAdapter {
  isAvailable(): boolean | Promise<boolean>
  encryptString(value: string): Buffer | Promise<Buffer>
  decryptString(value: Buffer): string | Promise<string>
}

interface SecretFile {
  schemaVersion: 1
  secrets: Record<string, string>
}

/**
 * Ciphertext only: Electron safeStorage encrypts each key, and the encrypted
 * bytes live in a small app-level file. There is no plaintext fallback; when
 * safeStorage is unavailable a remote key cannot be written at all.
 */
export function createSafeStorageSecretStore(
  filePath: string,
  adapter: SafeStorageAdapter
): SecretStore {
  async function load(): Promise<SecretFile> {
    try {
      const parsed = JSON.parse(await readFile(filePath, 'utf8')) as Partial<SecretFile>
      if (parsed.schemaVersion === 1 && parsed.secrets && typeof parsed.secrets === 'object') {
        return { schemaVersion: 1, secrets: parsed.secrets }
      }
    } catch {
      // Missing or corrupt: start from an empty store.
    }
    return { schemaVersion: 1, secrets: {} }
  }

  async function save(file: SecretFile): Promise<void> {
    await writeFileAtomic(filePath, `${JSON.stringify(file, null, 2)}\n`)
  }

  const secretKey = (credentialId: string): string => `connection:${credentialId}`

  return {
    async isAvailable() {
      return Promise.resolve(adapter.isAvailable())
    },

    async read(credentialId) {
      if (!(await adapter.isAvailable())) return null
      const file = await load()
      const encrypted = file.secrets[secretKey(credentialId)]
      if (!encrypted) return null
      try {
        return await adapter.decryptString(Buffer.from(encrypted, 'base64'))
      } catch {
        return null
      }
    },

    async write(credentialId, secret) {
      if (!(await adapter.isAvailable())) throw new Error('safeStorage unavailable')
      const file = await load()
      file.secrets[secretKey(credentialId)] = (await adapter.encryptString(secret)).toString(
        'base64'
      )
      await save(file)
    },

    async remove(credentialId) {
      const file = await load()
      const key = secretKey(credentialId)
      if (!(key in file.secrets)) return
      delete file.secrets[key]
      await save(file)
    }
  }
}
