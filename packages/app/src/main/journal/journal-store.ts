import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { JournalEventSchema, type JournalEvent } from '@sema/shared'

/**
 * The append-only journal (docs/design/journal-stats.md:242-245).
 *
 * `profiles/<id>/journal/events.jsonl` is the source of truth; SQLite is only a
 * rebuildable index. Writes go through one `O_APPEND`-mode append, so a reader
 * never sees a half-written line from this process. Reads validate every line
 * and skip a corrupt one with a warning instead of losing the profile.
 */
export interface JournalStore {
  append(profileId: string, events: readonly JournalEvent[]): Promise<void>
  read(profileId: string): Promise<{ events: JournalEvent[]; warnings: string[] }>
}

export interface JournalStoreOptions {
  onWarning?: (message: string) => void
}

const ID_PATTERN = /^[A-Za-z0-9_-]+$/

function checkId(value: string, label: string): string {
  if (!ID_PATTERN.test(value)) throw new Error(`${label}-invalid`)
  return value
}

export function createJournalStore(
  profilesDir: string,
  options: JournalStoreOptions = {}
): JournalStore {
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))
  // One in-process append writer: two settles must never interleave lines.
  let queue: Promise<void> = Promise.resolve()

  function journalFile(profileId: string): string {
    return join(profilesDir, checkId(profileId, 'profile-id'), 'journal', 'events.jsonl')
  }

  return {
    append(profileId, events) {
      if (events.length === 0) return Promise.resolve()
      const task = queue.then(async () => {
        const file = journalFile(profileId)
        // Validate before writing: one bad event must not poison the ledger.
        const lines = events.map((event) => JSON.stringify(JournalEventSchema.parse(event)))
        await mkdir(join(profilesDir, checkId(profileId, 'profile-id'), 'journal'), {
          recursive: true
        })
        await appendFile(file, `${lines.join('\n')}\n`, 'utf8')
      })
      queue = task.catch(() => {})
      return task
    },

    async read(profileId) {
      const file = journalFile(profileId)
      let text: string
      try {
        text = await readFile(file, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { events: [], warnings: [] }
        throw error
      }

      const events: JournalEvent[] = []
      const warnings: string[] = []
      const lines = text.split('\n')
      lines.forEach((line, index) => {
        if (line.trim().length === 0) return
        let raw: unknown
        try {
          raw = JSON.parse(line)
        } catch {
          const warning = `profiles/${profileId}/journal/events.jsonl: line ${index + 1} is not JSON, skipped`
          warnings.push(warning)
          onWarning(warning)
          return
        }
        const parsed = JournalEventSchema.safeParse(raw)
        if (!parsed.success) {
          const warning = `profiles/${profileId}/journal/events.jsonl: line ${index + 1} is not a valid event, skipped`
          warnings.push(warning)
          onWarning(warning)
          return
        }
        events.push(parsed.data)
      })

      return { events, warnings }
    }
  }
}
