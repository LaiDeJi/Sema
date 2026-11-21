import { copyFile, readFile } from 'node:fs/promises'
import {
  CONNECTION_SCHEMA_VERSION,
  ConnectionFileSchema,
  sanitizeConnectionFile,
  type ConnectionRecord
} from '@sema/shared'
import { writeFileAtomic } from './atomic-write'

export interface ConnectionStore {
  load(): Promise<{ connection: ConnectionRecord | null; warnings: string[] }>
  save(connection: ConnectionRecord): Promise<void>
}

export type ConnectionWarningLogger = (message: string) => void

/**
 * `userData/connections.json` — `{ schemaVersion: 1, connection: record | null }`.
 * Unknown keys are dropped with warnings; a corrupt file is copied to `.bak`
 * and treated as no connection.
 */
export function createConnectionStore(
  filePath: string,
  onWarning: ConnectionWarningLogger = console.warn
): ConnectionStore {
  async function backupCorruptFile(): Promise<void> {
    try {
      await copyFile(filePath, `${filePath}.bak`)
    } catch {
      // Best effort; the load already degrades to no connection.
    }
  }

  return {
    async load() {
      let rawText: string
      try {
        rawText = await readFile(filePath, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return { connection: null, warnings: [] }
        }
        throw error
      }

      let raw: unknown
      try {
        raw = JSON.parse(rawText)
      } catch {
        await backupCorruptFile()
        const warning = 'connections.json: unreadable JSON, treated as no connection'
        onWarning(warning)
        return { connection: null, warnings: [warning] }
      }

      const { value, warnings } = sanitizeConnectionFile(raw)
      for (const warning of warnings) onWarning(warning)

      const parsed = ConnectionFileSchema.safeParse(value)
      if (!parsed.success) {
        await backupCorruptFile()
        const warning = 'connections.json: invalid shape, treated as no connection'
        onWarning(warning)
        return { connection: null, warnings: [...warnings, warning] }
      }

      return { connection: parsed.data.connection, warnings }
    },

    async save(connection) {
      const contents = `${JSON.stringify(
        { schemaVersion: CONNECTION_SCHEMA_VERSION, connection },
        null,
        2
      )}\n`
      await writeFileAtomic(filePath, contents)
    }
  }
}
