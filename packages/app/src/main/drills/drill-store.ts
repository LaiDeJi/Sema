import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DrillSessionSchema,
  drillSessionSummary,
  type DrillSession,
  type DrillSessionSummary
} from '@sema/shared'
import { writeFileAtomic } from '../connection/atomic-write'
import { normalizeSentenceKey } from './set-builder'

/**
 * Round records live at `profiles/<id>/drills/<sessionId>.json`
 * (docs/design/drill-mode.md:94-138). One atomic file per round, written at the
 * end; history reads the same files, so there is no second source. A drill
 * record never writes a document and never appends to the journal.
 */
export interface DrillStore {
  save(session: DrillSession): Promise<DrillSession>
  get(profileId: string, sessionId: string): Promise<DrillSession>
  /** Newest first, no pagination in v1. */
  list(profileId: string): Promise<DrillSessionSummary[]>
  /** Normalised sentences attempted in any earlier round. */
  attemptedSentences(profileId: string): Promise<Set<string>>
  /** `练过 n 次`: source event id → rounds that prepared it (not attempts). */
  practiceCounts(profileId: string): Promise<Record<string, number>>
}

export interface DrillStoreOptions {
  onWarning?: (message: string) => void
}

const ID_PATTERN = /^[A-Za-z0-9_-]+$/

function safeId(value: string, label: string): string {
  if (!ID_PATTERN.test(value)) throw new Error(`${label}-invalid`)
  return value
}

export function createDrillStore(profilesDir: string, options: DrillStoreOptions = {}): DrillStore {
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))

  function drillsDir(profileId: string): string {
    return join(profilesDir, safeId(profileId, 'profile-id'), 'drills')
  }

  function sessionFile(profileId: string, sessionId: string): string {
    return join(drillsDir(profileId), `${safeId(sessionId, 'drill-session-id')}.json`)
  }

  async function readAll(profileId: string): Promise<DrillSession[]> {
    const dir = drillsDir(profileId)
    let names: string[]
    try {
      names = await readdir(dir)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }

    const sessions: DrillSession[] = []
    for (const name of names.sort()) {
      if (!name.endsWith('.json') || name.includes('.tmp-')) continue
      let raw: unknown
      try {
        raw = JSON.parse(await readFile(join(dir, name), 'utf8'))
      } catch {
        const warning = `profiles/${profileId}/drills/${name}: not JSON, skipped`
        onWarning(warning)
        continue
      }
      const parsed = DrillSessionSchema.safeParse(raw)
      if (!parsed.success) {
        const warning = `profiles/${profileId}/drills/${name}: not a valid session, skipped`
        onWarning(warning)
        continue
      }
      sessions.push(parsed.data)
    }
    return sessions
  }

  return {
    async save(session) {
      const parsed = DrillSessionSchema.parse(session)
      await writeFileAtomic(
        sessionFile(parsed.profileId, parsed.id),
        `${JSON.stringify(parsed, null, 2)}\n`
      )
      return parsed
    },

    async get(profileId, sessionId) {
      const raw = await readFile(sessionFile(profileId, sessionId), 'utf8')
      return DrillSessionSchema.parse(JSON.parse(raw))
    },

    async list(profileId) {
      const sessions = await readAll(profileId)
      return sessions
        .sort(
          (left, right) =>
            right.startedAt.localeCompare(left.startedAt) || left.id.localeCompare(right.id)
        )
        .map(drillSessionSummary)
    },

    async attemptedSentences(profileId) {
      const sessions = await readAll(profileId)
      const sentences = new Set<string>()
      for (const session of sessions) {
        for (const attempt of session.attempts) {
          sentences.add(normalizeSentenceKey(attempt.sentence))
        }
      }
      return sentences
    },

    async practiceCounts(profileId) {
      const sessions = await readAll(profileId)
      const counts: Record<string, number> = {}
      for (const session of sessions) {
        for (const eventId of new Set(session.sourceEventIds)) {
          counts[eventId] = (counts[eventId] ?? 0) + 1
        }
      }
      return counts
    }
  }
}
