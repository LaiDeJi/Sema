import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ModelTextSchema, modelTextHitLengthCap, type ModelText } from '@sema/shared'
import { writeFileAtomic } from '../connection/atomic-write'
import { safeId } from '../ids'
import { createKeyedQueue } from '../keyed-queue'

/**
 * One durable model text per `(profileId, topic.key)` (ADR-0011):
 * `profiles/<id>/topics/model-texts/<sha256(topicKey)>.json`, written
 * atomically (temp file + rename). The hash keeps arbitrary topic keys out of
 * filenames; the stored record carries the key itself and a read verifies it.
 *
 * Reads are forgiving: a missing, corrupt, or unrecognized file returns null
 * and the surface offers generation again. Unknown fields from an earlier
 * build are stripped, never fatal (CODING_STANDARDS.md). A model at a length
 * cap was cut by an endpoint enforcing `maxLength` (ADR-0006) and is filtered
 * at read time, like the topic batch. Settings changes never touch this store.
 */
const STORE_SCHEMA_VERSION = 1

const MODEL_TEXT_FIELDS = new Set([
  'topicKey',
  'topic',
  'text',
  'notesL1',
  'notesWithheld',
  'goalLevel',
  'guidance',
  'model',
  'effort',
  'generatedAt',
  'promptVersion',
  'basis'
])

export function modelTextFileName(topicKey: string): string {
  return `${createHash('sha256').update(topicKey).digest('hex')}.json`
}

/** Drop fields this build does not model so an older/newer file still opens. */
function reconcileModelText(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const record = raw as Record<string, unknown>
  const reconciled: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(record)) {
    if (MODEL_TEXT_FIELDS.has(field)) reconciled[field] = value
  }
  if (
    reconciled.topic &&
    typeof reconciled.topic === 'object' &&
    !Array.isArray(reconciled.topic)
  ) {
    const topic = { ...(reconciled.topic as Record<string, unknown>) }
    for (const field of Object.keys(topic)) {
      if (
        ![
          'key',
          'title',
          'prompt',
          'whyL1',
          'scenarioLabel',
          'focusCategory',
          'starter',
          'generatedAt'
        ].includes(field)
      ) {
        delete topic[field]
      }
    }
    // A topic block written before an own topic could be empty carries no why.
    if (typeof topic.whyL1 !== 'string') topic.whyL1 = ''
    if (topic.starter && typeof topic.starter === 'object' && !Array.isArray(topic.starter)) {
      const starter = { ...(topic.starter as Record<string, unknown>) }
      for (const field of Object.keys(starter)) {
        if (!['text', 'glossL1'].includes(field)) delete starter[field]
      }
      topic.starter = starter
    }
    reconciled.topic = topic
  }
  if (
    reconciled.goalLevel &&
    typeof reconciled.goalLevel === 'object' &&
    !Array.isArray(reconciled.goalLevel)
  ) {
    const goalLevel = { ...(reconciled.goalLevel as Record<string, unknown>) }
    for (const field of Object.keys(goalLevel)) {
      if (!['framework', 'level'].includes(field)) delete goalLevel[field]
    }
    reconciled.goalLevel = goalLevel
  }
  if (
    reconciled.basis &&
    typeof reconciled.basis === 'object' &&
    !Array.isArray(reconciled.basis)
  ) {
    const basis = { ...(reconciled.basis as Record<string, unknown>) }
    for (const field of Object.keys(basis)) {
      if (!['l1', 'targetLanguage', 'targetVariety', 'unit', 'targetWords'].includes(field)) {
        delete basis[field]
      }
    }
    reconciled.basis = basis
  }
  return reconciled
}

export interface ModelTextStore {
  load(profileId: string, topicKey: string): Promise<ModelText | null>
  save(profileId: string, model: ModelText): Promise<void>
}

export interface ModelTextStoreOptions {
  onWarning?: (message: string) => void
}

export function createModelTextStore(
  profilesDir: string,
  options: ModelTextStoreOptions = {}
): ModelTextStore {
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))
  const queue = createKeyedQueue()

  function storeDir(profileId: string): string {
    return join(profilesDir, safeId(profileId, 'profile-id'), 'topics', 'model-texts')
  }

  function storeFile(profileId: string, topicKey: string): string {
    return join(storeDir(profileId), modelTextFileName(topicKey))
  }

  return {
    async load(profileId, topicKey) {
      let raw: unknown
      try {
        raw = JSON.parse(await readFile(storeFile(profileId, topicKey), 'utf8'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        onWarning(`profiles/${profileId}/topics/model-texts: not JSON, skipped`)
        return null
      }

      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        onWarning(`profiles/${profileId}/topics/model-texts: not a valid model text, skipped`)
        return null
      }
      const record = raw as { schemaVersion?: unknown; modelText?: unknown }
      // A file from a newer store shape is unrecognized, not misread: it
      // reads as no model and the tab offers generation again.
      if (record.schemaVersion !== undefined && record.schemaVersion !== STORE_SCHEMA_VERSION) {
        onWarning(`profiles/${profileId}/topics/model-texts: not a valid model text, skipped`)
        return null
      }
      const parsed = ModelTextSchema.safeParse(reconcileModelText(record.modelText))
      if (!parsed.success || parsed.data.topicKey !== topicKey) {
        onWarning(`profiles/${profileId}/topics/model-texts: not a valid model text, skipped`)
        return null
      }
      if (modelTextHitLengthCap(parsed.data.text, parsed.data.notesL1)) return null
      return parsed.data
    },

    async save(profileId, model) {
      const parsed = ModelTextSchema.parse(model)
      await queue(`${profileId}\u0000${parsed.topicKey}`, async () => {
        await writeFileAtomic(
          storeFile(profileId, parsed.topicKey),
          `${JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, modelText: parsed }, null, 2)}\n`
        )
      })
    }
  }
}
