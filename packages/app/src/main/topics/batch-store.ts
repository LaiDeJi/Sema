import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { TopicBatchSchema, topicDraftHitLengthCap, type TopicBatch } from '@sema/shared'
import { writeFileAtomic } from '../connection/atomic-write'
import { safeId } from '../ids'

/**
 * The latest visible topic batch, one atomic file per profile:
 * `profiles/<id>/topics/last-batch.json`. Generated candidates survive a
 * restart even when none was chosen; practice documents remain the durable
 * record for chosen topics. There is no archive and no history.
 *
 * The file is a cache, not a second source for documents: a missing or corrupt
 * file simply returns null, and Topics offers Generate again.
 */
const CACHE_SCHEMA_VERSION = 1

export interface TopicBatchStore {
  load(profileId: string): Promise<TopicBatch | null>
  save(profileId: string, batch: TopicBatch): Promise<void>
  clear(profileId: string): Promise<void>
}

export interface TopicBatchStoreOptions {
  onWarning?: (message: string) => void
}

export function createTopicBatchStore(
  profilesDir: string,
  options: TopicBatchStoreOptions = {}
): TopicBatchStore {
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))
  const queues = new Map<string, Promise<void>>()

  function storeDir(profileId: string): string {
    return join(profilesDir, safeId(profileId, 'profile-id'), 'topics')
  }

  function storeFile(profileId: string): string {
    return join(storeDir(profileId), 'last-batch.json')
  }

  function enqueue(profileId: string, operation: () => Promise<void>): Promise<void> {
    const previous = queues.get(profileId) ?? Promise.resolve()
    const next = previous.then(operation, operation)
    queues.set(profileId, next)
    const settle = (): void => {
      if (queues.get(profileId) === next) queues.delete(profileId)
    }
    void next.then(settle, settle)
    return next
  }

  return {
    async load(profileId) {
      await queues.get(profileId)?.catch(() => {})
      let raw: unknown
      try {
        raw = JSON.parse(await readFile(storeFile(profileId), 'utf8'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        onWarning(`profiles/${profileId}/topics/last-batch.json: not JSON, skipped`)
        return null
      }

      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        onWarning(`profiles/${profileId}/topics/last-batch.json: not a valid batch, skipped`)
        return null
      }
      const record = raw as { schemaVersion?: unknown; batch?: unknown }
      const parsed = TopicBatchSchema.safeParse(record.batch)
      if (record.schemaVersion !== CACHE_SCHEMA_VERSION || !parsed.success) {
        onWarning(`profiles/${profileId}/topics/last-batch.json: not a valid batch, skipped`)
        return null
      }
      // A candidate at a length cap was cut by a provider enforcing maxLength
      // as a generation cap (ADR 0006). Filter it at read time so an already
      // persisted batch migrates without rewriting the file; the next Generate
      // replaces it. Nothing left means Topics offers Generate again.
      const candidates = parsed.data.candidates.filter(
        (candidate) => !topicDraftHitLengthCap(candidate)
      )
      if (candidates.length === 0) return null
      return candidates.length === parsed.data.candidates.length
        ? parsed.data
        : { ...parsed.data, candidates }
    },

    async save(profileId, batch) {
      const parsed = TopicBatchSchema.parse(batch)
      await enqueue(profileId, async () => {
        await writeFileAtomic(
          storeFile(profileId),
          `${JSON.stringify({ schemaVersion: CACHE_SCHEMA_VERSION, batch: parsed }, null, 2)}\n`
        )
      })
    },

    async clear(profileId) {
      await enqueue(profileId, async () => {
        await rm(storeFile(profileId), { force: true })
      })
    }
  }
}
