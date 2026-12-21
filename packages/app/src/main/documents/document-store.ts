import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  DISCUSSION_THREAD_MAX,
  DOCUMENT_SCHEMA_VERSION,
  DiscussionMessageSchema,
  DocumentCreateDraftSchema,
  DocumentFromTopicDraftSchema,
  DocumentSchema,
  OwnTopicDraftSchema,
  DocumentVersionSchema,
  ProfileSettingsSchema,
  TipTapDocumentSchema,
  UNTITLED_DOCUMENT_TITLE,
  carryDiscussions,
  countWritingUnits,
  emptyWorkingDocument,
  extractTextFromTipTap,
  normalizeTipTapHardBreaks,
  reviewModeOf,
  targetUnit,
  type DiscussionMessage,
  type Document,
  type DocumentCreateDraft,
  type DocumentFromTopicDraft,
  type DocumentMeta,
  type DocumentVersion,
  type Issue,
  type LevelRef,
  type OwnTopicDraft,
  type ProfileSettings,
  type ReasoningEffort,
  type ReviewKind,
  type TipTapDocument
} from '@sema/shared'
import { writeFileAtomic } from '../connection/atomic-write'
import { safeId } from '../ids'
import { createKeyedQueue } from '../keyed-queue'
import { normalizeLegacyImprovementDocument } from './migrate-improvement-modes'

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
  /**
   * 自拟题目 (ADR-0011): one practice document carrying the learner's own
   * topic. Main assigns the `own-…` topic key; the topic is fixed once created.
   */
  createFromOwnTopic(profileId: string, draft: OwnTopicDraft): Promise<Document>
  get(profileId: string, documentId: string): Promise<Document>
  /** Every readable document with its versions, for journal reconciliation. */
  all(profileId: string): Promise<Document[]>
  saveWorking(profileId: string, documentId: string, working: TipTapDocument): Promise<Document>
  /** Settle: append the version, or replace the latest report for unchanged text. */
  applyReview(profileId: string, documentId: string, review: ReviewInput): Promise<ReviewResult>
  /** Mode 2: appends one immutable improvement version; never touches the draft. */
  applyImprovement(
    profileId: string,
    documentId: string,
    improvement: ImprovementInput
  ): Promise<ReviewResult>
  /** Appends one follow-up message to a version's issue thread, atomically. */
  appendDiscussionMessage(
    profileId: string,
    documentId: string,
    documentVersionId: string,
    issueId: string,
    message: DiscussionMessage
  ): Promise<{ document: Document; version: DocumentVersion }>
  /** Best-effort rollback for a settle whose journal append failed. */
  restore(profileId: string, document: Document): Promise<void>
}

/** Everything a settled correctness run contributes to one version. */
export interface ReviewInput {
  text: string
  issues: Issue[]
  summaryL1: string
  estimatedLevel: LevelRef
  wordCount: number
  model: string
  effort?: ReasoningEffort
  reviewKind?: ReviewKind
  revisionOf?: string
  resolvedIssues?: Issue[]
  elapsedMs: number
}

/** Everything a settled improvement run contributes to one version. */
export interface ImprovementInput {
  /** The learner's original immutable text, never the improved output. */
  text: string
  wordCount: number
  model: string
  effort?: ReasoningEffort
  elapsedMs: number
  improvement: {
    text: string
    notesL1: string[]
    goalLevel: LevelRef
    /** The learner's guidance for this re-run; absent when there was none. */
    reason?: string
    /** Notes omitted because their quotes exist in neither text. */
    notesWithheld?: number
  }
}

export interface ReviewResult {
  document: Document
  version: DocumentVersion
  /** True when the latest version's report was replaced instead of appended. */
  replaced: boolean
  /** The issue payloads the replaced report had; empty for a new version. */
  previousIssues: Issue[]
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
  hasVersions: boolean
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
 * keeps its previous id, even when its suggested fix or L1 explanation
 * changed. The correction text is then filed as an append-only revision.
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
  /**
   * Read-modify-write operations share one queue per document. A draft autosave
   * and a follow-up append (or a settle) must never overwrite each other with
   * an older snapshot; every write itself is still temp-file + rename.
   */
  const documentQueues = createKeyedQueue()

  function serialize<T>(profileId: string, documentId: string, task: () => Promise<T>): Promise<T> {
    return documentQueues(`${profileId}\u0000${documentId}`, task)
  }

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
    // The startup migration normally renames legacy `refinement` versions on
    // disk. This read-time fallback keeps them readable if that pass was
    // skipped or failed; it never writes and preserves the canonical payload.
    const normalized = normalizeLegacyImprovementDocument(stripLegacyRunSettings(raw))
    const parsed = DocumentSchema.safeParse(normalized.value)
    if (!parsed.success) throw new Error('document-invalid')
    if (parsed.data.id !== documentId) throw new Error('document-invalid')
    return parsed.data
  }

  /**
   * Drafts written before model/effort moved to Settings can still carry those
   * keys. Ignore them on read so the next run uses the app-wide connection;
   * the next atomic save writes a document without them. Historical versions
   * keep their own model/effort provenance and are never rewritten.
   */
  function stripLegacyRunSettings(raw: unknown): unknown {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
    const source = raw as Record<string, unknown>
    if (!source.meta || typeof source.meta !== 'object' || Array.isArray(source.meta)) return raw
    const meta = { ...(source.meta as Record<string, unknown>) }
    if (!('modelId' in meta) && !('effort' in meta)) return raw
    delete meta.modelId
    delete meta.effort
    return { ...source, meta }
  }

  function summary(document: Document): DocumentSummary {
    return {
      id: document.id,
      meta: document.meta,
      wordCount: countWritingUnits(extractTextFromTipTap(document.working), document.meta.unit),
      hasVersions: document.versions.length > 0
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

    async createFromOwnTopic(profileId, draft) {
      const profile = await readProfile(profileId)
      const parsed = OwnTopicDraftSchema.parse(draft)
      const timestamp = now()
      const document: Document = {
        schemaVersion: DOCUMENT_SCHEMA_VERSION,
        id: safeId(newId(), 'document-id'),
        meta: {
          title: parsed.title?.trim() || UNTITLED_DOCUMENT_TITLE,
          kind: 'practice',
          targetWords: parsed.targetWords,
          unit: targetUnit(profile.targetLanguage),
          topic: {
            key: `own-${safeId(newId(), 'document-id')}`,
            title: parsed.title?.trim()
              ? parsed.title.trim()
              : parsed.prompt.trim().slice(0, 120) || UNTITLED_DOCUMENT_TITLE,
            prompt: parsed.prompt.trim(),
            whyL1: '',
            generatedAt: timestamp
          },
          createdAt: timestamp,
          updatedAt: timestamp
        },
        working: emptyWorkingDocument(),
        versions: []
      }
      await write(document, profileId)
      return document
    },

    async get(profileId, documentId) {
      await readProfile(profileId)
      return read(profileId, documentId)
    },

    async all(profileId) {
      await readProfile(profileId)
      return scan(profileId)
    },

    async saveWorking(profileId, documentId, working) {
      await readProfile(profileId)
      // Defensive boundary: even a caller that still sends a legacy hard break
      // stores ordinary paragraphs, and the immutable versions stay untouched.
      const parsed = TipTapDocumentSchema.parse(working)
      const normalized = normalizeTipTapHardBreaks(parsed)
      return serialize(profileId, documentId, async () => {
        const existing = await read(profileId, documentId)
        // Opening a document remounts TipTap and autosaves the same draft;
        // History may only reorder when the prose actually changed.
        if (isDeepStrictEqual(existing.working, normalized)) return existing
        const updated: Document = {
          ...existing,
          meta: { ...existing.meta, updatedAt: now() },
          working: normalized,
          versions: existing.versions
        }
        await write(updated, profileId)
        return updated
      })
    },

    async restore(profileId, document) {
      await readProfile(profileId)
      const parsed = DocumentSchema.parse(document)
      if (parsed.id !== document.id) throw new Error('document-invalid')
      await serialize(profileId, document.id, () => write(parsed, profileId))
    },

    async applyReview(profileId, documentId, review) {
      await readProfile(profileId)
      return serialize(profileId, documentId, async () => {
        const existing = await read(profileId, documentId)
        const reviewedAt = now()
        const latest = existing.versions.at(-1)
        // Unchanged correctness text replaces that version's report; the id and
        // position stay, so journal events already filed for it still address
        // the same snapshot. An improvement version is a different kind of
        // snapshot and is never replaced by a correctness report.
        const latestIsCorrectness = latest !== undefined && reviewModeOf(latest) === 'correctness'
        const replaced = latestIsCorrectness && latest.text === review.text
        const issues = replaced ? preserveIssueIds(latest.issues, review.issues) : review.issues
        // Threads belong to preserved issue ids only. A changed draft becomes a
        // new version and leaves old conversations on their original version.
        const discussions = replaced
          ? carryDiscussions(
              latest.discussions,
              issues.map((issue) => issue.id)
            )
          : undefined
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
          ...(review.effort !== undefined ? { effort: review.effort } : {}),
          // `full` is the legacy default, so it stays off the record.
          ...(review.reviewKind === 'revision' ? { reviewKind: 'revision' as const } : {}),
          ...(review.revisionOf !== undefined ? { revisionOf: review.revisionOf } : {}),
          ...(review.resolvedIssues !== undefined ? { resolvedIssues: review.resolvedIssues } : {}),
          elapsedMs: review.elapsedMs,
          ...(discussions !== undefined ? { discussions } : {})
        })

        const versions = replaced
          ? [...existing.versions.slice(0, -1), version]
          : [...existing.versions, version]
        const updated: Document = { ...existing, versions }
        await write(updated, profileId)
        return {
          document: updated,
          version,
          replaced,
          previousIssues: replaced ? [...latest.issues] : []
        }
      })
    },

    async applyImprovement(profileId, documentId, review) {
      await readProfile(profileId)
      return serialize(profileId, documentId, async () => {
        const existing = await read(profileId, documentId)
        const version = DocumentVersionSchema.parse({
          id: newVersionId(),
          documentId,
          reviewedAt: now(),
          mode: 'improvement',
          text: review.text,
          issues: [],
          wordCount: review.wordCount,
          model: review.model,
          ...(review.effort !== undefined ? { effort: review.effort } : {}),
          elapsedMs: review.elapsedMs,
          improvement: {
            text: review.improvement.text,
            notesL1: review.improvement.notesL1,
            goalLevel: review.improvement.goalLevel,
            ...(review.improvement.reason !== undefined
              ? { reason: review.improvement.reason }
              : {}),
            ...(review.improvement.notesWithheld !== undefined
              ? { notesWithheld: review.improvement.notesWithheld }
              : {})
          }
        })

        // An improvement is immutable and new each time; always append. It never
        // carries issues or discussions, and it never creates a journal event.
        const updated: Document = { ...existing, versions: [...existing.versions, version] }
        await write(updated, profileId)
        return {
          document: updated,
          version,
          replaced: false,
          previousIssues: []
        }
      })
    },

    async appendDiscussionMessage(profileId, documentId, documentVersionId, issueId, message) {
      await readProfile(profileId)
      const parsedMessage = DiscussionMessageSchema.parse(message)
      return serialize(profileId, documentId, async () => {
        const existing = await read(profileId, documentId)
        const version = existing.versions.find((entry) => entry.id === documentVersionId)
        if (!version) throw new Error('document-version-not-found')
        if (!version.issues.some((issue) => issue.id === issueId)) {
          throw new Error('issue-not-found')
        }

        const thread = version.discussions?.[issueId] ?? { messages: [] }
        if (thread.messages.length >= DISCUSSION_THREAD_MAX) {
          throw new Error('discussion-thread-full')
        }
        const updatedVersion: DocumentVersion = {
          ...version,
          discussions: {
            ...version.discussions,
            [issueId]: { messages: [...thread.messages, parsedMessage] }
          }
        }
        const updated: Document = {
          ...existing,
          versions: existing.versions.map((entry) =>
            entry.id === documentVersionId ? updatedVersion : entry
          )
        }
        await write(updated, profileId)
        return { document: updated, version: updatedVersion }
      })
    }
  }
}
