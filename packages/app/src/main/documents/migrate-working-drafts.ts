import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DocumentSchema,
  normalizeTipTapHardBreaks,
  type TipTapDocument,
  type TipTapNode
} from '@sema/shared'
import { writeFileAtomic } from '../connection/atomic-write'

export interface WorkingDraftMigrationResult {
  profiles: number
  documents: number
  rewritten: number
  skipped: number
}

export interface WorkingDraftMigrationOptions {
  onWarning?: (message: string) => void
}

function containsHardBreak(node: TipTapNode): boolean {
  if (node.type === 'hardBreak') return true
  return (node.content ?? []).some((child) => containsHardBreak(child))
}

/**
 * One startup pass over every stored working draft, before the first window
 * opens. A hard break is the old Shift+Enter line break; the editor no longer
 * has that node, so leaving one on disk would silently merge its two lines.
 *
 * The transform touches only `working`. Meta, timestamps, and every immutable
 * version are copied through byte-for-byte, a document with nothing to change
 * is not rewritten at all, and each write is atomic. A corrupt or unreadable
 * file is reported and skipped rather than blocking the app.
 */
export async function migrateWorkingDraftHardBreaks(
  profilesDir: string,
  options: WorkingDraftMigrationOptions = {}
): Promise<WorkingDraftMigrationResult> {
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))
  const result: WorkingDraftMigrationResult = {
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

      const parsed = DocumentSchema.safeParse(raw)
      if (!parsed.success || parsed.data.id !== documentId) {
        result.skipped += 1
        onWarning(`${label}: document-invalid, document skipped`)
        continue
      }

      const working: TipTapDocument = parsed.data.working
      if (!containsHardBreak({ type: 'doc', content: working.content })) continue

      const normalized = normalizeTipTapHardBreaks(working)
      // Keep every field this app does not own exactly as it was, including
      // bytes that the Zod contract would otherwise strip on a rewrite.
      const candidate =
        raw && typeof raw === 'object' && !Array.isArray(raw)
          ? { ...(raw as Record<string, unknown>), working: normalized }
          : null
      if (!candidate || !DocumentSchema.safeParse(candidate).success) {
        result.skipped += 1
        onWarning(`${label}: normalized document-invalid, document skipped`)
        continue
      }

      try {
        await writeFileAtomic(file, `${JSON.stringify(candidate, null, 2)}\n`)
        result.rewritten += 1
      } catch (error) {
        result.skipped += 1
        onWarning(`${label}: ${(error as Error).message}, document skipped`)
      }
    }
  }

  return result
}
