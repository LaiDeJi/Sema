import { isDeepStrictEqual } from 'node:util'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DocumentSchema } from '@sema/shared'
import { writeFileAtomic } from '../connection/atomic-write'

/**
 * The goal-level writing mode was renamed from `refinement` to `improvement`.
 * Stored versions still carry the old mode and payload key until this one
 * startup pass rewrites them. Only those two names change: every other field,
 * including unknown future fields, is copied through as it was.
 */
export interface ImprovementModeMigrationResult {
  profiles: number
  documents: number
  rewritten: number
  skipped: number
}

export interface ImprovementModeMigrationOptions {
  onWarning?: (message: string) => void
}

export interface LegacyImprovementNormalization {
  /** The same document with legacy version names normalized in memory. */
  value: unknown
  /** True when at least one version needed a rename. */
  changed: boolean
  /** Version ids whose legacy and canonical payloads disagree. */
  conflicts: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key)
}

/** Renames one key without moving it past the fields around it. */
function renameKey(
  value: Record<string, unknown>,
  from: string,
  to: string
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key === from ? to : key, entry])
  )
}

/**
 * Read-time fallback and the core of the startup migration. A document with
 * `mode: 'refinement'` or a `refinement` payload is normalized to
 * `mode: 'improvement'` and `improvement`. Both keys with equal values collapse
 * to the canonical one; both keys with different values keep the canonical
 * payload for reading and report a conflict so the migration leaves the file
 * untouched.
 */
export function normalizeLegacyImprovementDocument(raw: unknown): LegacyImprovementNormalization {
  if (!isRecord(raw) || !Array.isArray(raw.versions)) {
    return { value: raw, changed: false, conflicts: [] }
  }

  const conflicts: string[] = []
  let changed = false
  const versions = (raw.versions as unknown[]).map((entry: unknown) => {
    if (!isRecord(entry)) return entry

    const hasLegacyMode = entry.mode === 'refinement'
    const hasLegacyPayload = hasOwn(entry, 'refinement')
    const hasCanonicalPayload = hasOwn(entry, 'improvement')
    if (!hasLegacyMode && !hasLegacyPayload) return entry

    let version: Record<string, unknown> = entry
    if (hasLegacyMode) {
      version = { ...version, mode: 'improvement' }
      changed = true
    }

    if (hasLegacyPayload && hasCanonicalPayload) {
      if (!isDeepStrictEqual(entry.refinement, entry.improvement)) {
        const id = typeof entry.id === 'string' && entry.id.length > 0 ? entry.id : 'unknown'
        conflicts.push(id)
      }
      version = { ...version }
      delete version.refinement
      changed = true
      return version
    }

    if (hasLegacyPayload) {
      version = renameKey(version, 'refinement', 'improvement')
      changed = true
    }
    return version
  })

  if (!changed) return { value: raw, changed: false, conflicts: [] }
  return { value: { ...raw, versions }, changed: true, conflicts }
}

/**
 * One startup pass over every stored document. A document with nothing to
 * rename is not rewritten at all; each changed file is validated before an
 * atomic temp-file + rename. A corrupt or conflicting file is reported and
 * skipped rather than blocking the app, and the read-time fallback still makes
 * its legacy versions readable.
 */
export async function migrateImprovementModes(
  profilesDir: string,
  options: ImprovementModeMigrationOptions = {}
): Promise<ImprovementModeMigrationResult> {
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))
  const result: ImprovementModeMigrationResult = {
    profiles: 0,
    documents: 0,
    rewritten: 0,
    skipped: 0
  }

  let profileEntries
  try {
    profileEntries = await readdir(profilesDir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return result
    throw error
  }

  for (const profileEntry of profileEntries) {
    if (!profileEntry.isDirectory()) continue
    result.profiles += 1

    const documentsDir = join(profilesDir, profileEntry.name, 'documents')
    let documentEntries
    try {
      documentEntries = await readdir(documentsDir, { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        onWarning(
          `profiles/${profileEntry.name}/documents: ${(error as Error).message}, folder skipped`
        )
      }
      continue
    }

    for (const entry of documentEntries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      result.documents += 1

      const file = join(documentsDir, entry.name)
      const documentId = entry.name.slice(0, -'.json'.length)
      const label = `profiles/${profileEntry.name}/documents/${entry.name}`

      let rawText: string
      try {
        rawText = await readFile(file, 'utf8')
      } catch (error) {
        result.skipped += 1
        onWarning(`${label}: ${(error as Error).message}, document skipped`)
        continue
      }

      let raw: unknown
      try {
        raw = JSON.parse(rawText)
      } catch (error) {
        result.skipped += 1
        onWarning(`${label}: ${(error as Error).message}, document skipped`)
        continue
      }

      const normalized = normalizeLegacyImprovementDocument(raw)
      if (normalized.conflicts.length > 0) {
        result.skipped += 1
        onWarning(
          `${label}: conflicting improvement payload for version ${normalized.conflicts.join(', ')}, document skipped`
        )
        continue
      }
      if (!normalized.changed) {
        // Nothing to rename, but still report a document the app could not
        // open, so a corrupt file is visible without being rewritten.
        const parsed = DocumentSchema.safeParse(raw)
        if (!parsed.success || parsed.data.id !== documentId) {
          result.skipped += 1
          onWarning(`${label}: document-invalid, document skipped`)
        }
        continue
      }

      const parsed = DocumentSchema.safeParse(normalized.value)
      if (!parsed.success || parsed.data.id !== documentId) {
        result.skipped += 1
        onWarning(`${label}: document-invalid, document skipped`)
        continue
      }

      try {
        await writeFileAtomic(file, `${JSON.stringify(normalized.value, null, 2)}\n`)
        result.rewritten += 1
      } catch (error) {
        result.skipped += 1
        onWarning(`${label}: ${(error as Error).message}, document skipped`)
      }
    }
  }

  return result
}
