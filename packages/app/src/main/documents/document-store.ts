import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DOCUMENT_SCHEMA_VERSION,
  DocumentCreateDraftSchema,
  DocumentFromTopicDraftSchema,
  DocumentSchema,
  DocumentVersionSchema,
  ProfileSettingsSchema,
  TipTapDocumentSchema,
  UNTITLED_DOCUMENT_TITLE,
  countWritingUnits,
  emptyWorkingDocument,
  extractTextFromTipTap,
  targetUnit,
  type Document,
  type DocumentCreateDraft,
  type DocumentFromTopicDraft,
  type DocumentMeta,
  type DocumentVersion,
  type Issue,
  type LevelRef,
  type ProfileSettings,
  type TipTapDocument
} from '@sema/shared'
import { writeFileAtomic } from '../connection/atomic-write'
import { safeId } from '../ids'

/**
 * One `profiles/<id>/documents/<documentId>.json` per document
 * (docs/design/llm-call-states.md, docs/design/new-document-panel.md).
 * The working draft is written whole on every autosave through a temp file +
 * rename; `versions` is reserved for #20's immutable review snapshots.
 */
export interface DocumentStore {
  list(profileId: string): Promise<DocumentSummary[]>
  create(profileId: string, draft: DocumentCreateDraft): Promise<Document>
  /**
   * `documents:openOrCreateFromTopic` (#26): one practice document per
   * `(profileId, topic.key)`. A repeated call returns the existing document
   * untouched, even when the panel's title or target changed.
   */
  openOrCreateFromTopic(profileId: string, draft: DocumentFromTopicDraft): Promise<Document>
  get(profileId: string, documentId: string): Promise<Document>
  saveWorking(profileId: string, documentId: string, working: TipTapDocument): Promise<Document>
  /** Settle: append the version, or replace the latest report for unchanged text. */
  applyReview(profileId: string, documentId: string, review: ReviewInput): Promise<ReviewResult>
  /** Best-effort rollback for a settle whose journal append failed. */
  restore(profileId: string, document: Document): Promise<void>
}

/** Everything a settled feedback run contributes to one version. */
export interface ReviewInput {
  text: string
  issues: Issue[]
  summaryL1: string
  estimatedLevel: LevelRef
  wordCount: number
  model: string
  elapsedMs: number
}

export interface ReviewResult {
  document: Document
  version: DocumentVersion
  /** True when the latest version's report was replaced instead of appended. */
  replaced: boolean
}

export interface DocumentStoreOptions {
  newId?: () => string
  newVersionId?: () => string
  now?: () => string
  onWarning?: (message: string) => void
}

export interface DocumentSummary {
  id: string
  meta: DocumentMeta
  wordCount: number
}

/** The identity a report keeps when the same issue is found again. */
function issueMatchKey(issue: Issue): string {
  return [
    issue.quote.normalize('NFKC').replace(/\s+/gu, ' ').trim(),
    issue.start,
    issue.end,
    issue.category.normalize('NFKC').trim()
  ].join('\u0000')
}

/**
 * An unchanged re-run replaces the version's report but keeps the journal
 * usable: an issue that still matches (normalized quote + span + category)
 * keeps its previous id, so `documentVersionId + issue.id` links resolve.
 */
function preserveIssueIds(previous: readonly Issue[], next: readonly Issue[]): Issue[] {
  const priorIds = new Map<string, string>()
  for (const issue of previous) {
    const key = issueMatchKey(issue)
    if (!priorIds.has(key)) priorIds.set(key, issue.id)
  }
  const used = new Set<string>()
  return next.map((issue) => {
    const id = priorIds.get(issueMatchKey(issue))
    if (id === undefined || used.has(id)) return issue
    used.add(id)
    return { ...issue, id }
  })
}

export function createDocumentStore(
  profilesDir: string,
  options: DocumentStoreOptions = {}
): DocumentStore {
  const newId = options.newId ?? (() => randomUUID())
  const newVersionId = options.newVersionId ?? (() => randomUUID())
  const now = options.now ?? (() => new Date().toISOString())
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))

  function documentsDir(profileId: string): string {
    return join(profilesDir, safeId(profileId, 'profile-id'), 'documents')
  }

  function documentFile(profileId: string, documentId: string): string {
    return join(documentsDir(profileId), `${safeId(documentId, 'document-id')}.json`)
  }

  async function readProfile(profileId: string): Promise<ProfileSettings> {
    let text: string
    try {
      text = await readFile(
        join(profilesDir, safeId(profileId, 'profile-id'), 'settings.json'),
        'utf8'
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error('profile-not-found', { cause: error })
      }
      throw error
    }

    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch (error) {
      throw new Error('profile-invalid', { cause: error })
    }

    const parsed = ProfileSettingsSchema.safeParse(raw)
    if (!parsed.success) throw new Error('profile-invalid')
    return parsed.data
  }

  async function write(document: Document, profileId: string): Promise<void> {
    await writeFileAtomic(
      documentFile(profileId, document.id),
      `${JSON.stringify(document, null, 2)}\n`
    )
  }

  async function read(profileId: string, documentId: string): Promise<Document> {
    const file = documentFile(profileId, documentId)
    let text: string
    try {
      text = await readFile(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error('document-not-found', { cause: error })
      }
      throw error
    }

    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch (error) {
      throw new Error('document-invalid', { cause: error })
    }
    const parsed = DocumentSchema.safeParse(raw)
    if (!parsed.success) throw new Error('document-invalid')
    if (parsed.data.id !== documentId) throw new Error('document-invalid')
    return parsed.data
  }

  function summary(document: Document): DocumentSummary {
    return {
      id: document.id,
      meta: document.meta,
      wordCount: countWritingUnits(extractTextFromTipTap(document.working), document.meta.unit)
    }
  }

  /** Every readable document file, newest-first sorting left to the caller. */
  async function scan(profileId: string): Promise<Document[]> {
    let entries
    try {
      entries = await readdir(documentsDir(profileId), { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }

    const documents: Document[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const documentId = entry.name.slice(0, -'.json'.length)
      try {
        documents.push(await read(profileId, documentId))
      } catch (error) {
        const message = `profiles/${profileId}/documents/${entry.name}: ${(error as Error).message}, document skipped`
        onWarning(message)
      }
    }
    return documents
  }

  /** In-flight create for one topic key, so two calls cannot write two files. */
  const pendingTopicCreates = new Map<string, Promise<Document>>()

  return {
    async list(profileId) {
      await readProfile(profileId)

      return (await scan(profileId))
        .sort((left, right) => {
          const byUpdate = right.meta.updatedAt.localeCompare(left.meta.updatedAt)
          return byUpdate !== 0 ? byUpdate : left.id.localeCompare(right.id)
        })
        .map(summary)
    },

    async create(profileId, draft) {
      const profile = await readProfile(profileId)
      const parsed = DocumentCreateDraftSchema.parse(draft)
      const id = safeId(newId(), 'document-id')
      const timestamp = now()
      const title = parsed.title?.trim() || UNTITLED_DOCUMENT_TITLE

      const document: Document = {
        schemaVersion: DOCUMENT_SCHEMA_VERSION,
        id,
        meta: {
          title,
          kind: parsed.kind,
          ...(parsed.scenarioId ? { scenarioId: parsed.scenarioId } : {}),
          targetWords: parsed.targetWords,
          unit: targetUnit(profile.targetLanguage),
          createdAt: timestamp,
          updatedAt: timestamp
        },
        working: emptyWorkingDocument(),
        versions: []
      }

      await write(document, profileId)
      return document
    },

    async openOrCreateFromTopic(profileId, draft) {
      const parsed = DocumentFromTopicDraftSchema.parse(draft)
      const pendingKey = `${profileId}\u0000${parsed.candidate.key}`
      const pending = pendingTopicCreates.get(pendingKey)
      if (pending) return pending

      const run = (async (): Promise<Document> => {
        const profile = await readProfile(profileId)
        const existing = (await scan(profileId)).find(
          (document) =>
            document.meta.kind === 'practice' && document.meta.topic?.key === parsed.candidate.key
        )
        // Idempotency wins over the panel's later title/target edits: the
        // started topic keeps the document it already created.
        if (existing) return existing

        const candidate = parsed.candidate
        const id = safeId(newId(), 'document-id')
        const timestamp = now()
        const document: Document = {
          schemaVersion: DOCUMENT_SCHEMA_VERSION,
          id,
          meta: {
            title: parsed.title?.trim() || UNTITLED_DOCUMENT_TITLE,
            kind: 'practice',
            ...(candidate.scenarioId ? { scenarioId: candidate.scenarioId } : {}),
            targetWords: parsed.targetWords,
            unit: targetUnit(profile.targetLanguage),
            topic: {
              key: candidate.key,
              title: candidate.title,
              prompt: candidate.prompt,
              whyL1: candidate.whyL1,
              ...(candidate.scenarioLabel ? { scenarioLabel: candidate.scenarioLabel } : {}),
              ...(candidate.focusCategory ? { focusCategory: candidate.focusCategory } : {}),
              ...(candidate.starter ? { starter: candidate.starter } : {}),
              generatedAt: parsed.generatedAt
            },
            createdAt: timestamp,
            updatedAt: timestamp
          },
          working: emptyWorkingDocument(),
          versions: []
        }

        // The prompt, why-line, and starter are metadata only: the body stays
        // blank, so neither the word count nor feedback can see them.
        await write(document, profileId)
        return document
      })()

      pendingTopicCreates.set(pendingKey, run)
      try {
        return await run
      } finally {
        pendingTopicCreates.delete(pendingKey)
      }
    },

    async get(profileId, documentId) {
      await readProfile(profileId)
      return read(profileId, documentId)
    },

    async saveWorking(profileId, documentId, working) {
      await readProfile(profileId)
      const parsed = TipTapDocumentSchema.parse(working)
      const existing = await read(profileId, documentId)
      const updated: Document = {
        ...existing,
        meta: { ...existing.meta, updatedAt: now() },
        working: parsed,
        versions: existing.versions
      }
      await write(updated, profileId)
      return updated
    },

    async restore(profileId, document) {
      await readProfile(profileId)
      const parsed = DocumentSchema.parse(document)
      if (parsed.id !== document.id) throw new Error('document-invalid')
      await write(parsed, profileId)
    },

    async applyReview(profileId, documentId, review) {
      await readProfile(profileId)
      const existing = await read(profileId, documentId)
      const reviewedAt = now()
      const latest = existing.versions.at(-1)
      // Unchanged text replaces that version's report; the id and position stay,
      // so journal events already filed for it still address the same snapshot.
      const replaced = latest !== undefined && latest.text === review.text
      const issues = replaced ? preserveIssueIds(latest.issues, review.issues) : review.issues
      const version = DocumentVersionSchema.parse({
        id: replaced ? latest.id : newVersionId(),
        documentId,
        reviewedAt,
        text: review.text,
        issues,
        summaryL1: review.summaryL1,
        estimatedLevel: review.estimatedLevel,
        wordCount: review.wordCount,
        model: review.model,
        elapsedMs: review.elapsedMs
      })

      const versions = replaced
        ? [...existing.versions.slice(0, -1), version]
        : [...existing.versions, version]
      const updated: Document = { ...existing, versions }
      await write(updated, profileId)
      return { document: updated, version, replaced }
    }
  }
}
