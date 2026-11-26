import { z } from 'zod'
import { IssueDiscussionsSchema } from './discussion'
import { IssueSchema } from './feedback'
import { LevelRefSchema } from './levels'
import { TARGET_UNITS, type TargetUnit } from './languages'
import { ScenarioIdSchema } from './scenarios'
import { TopicCandidateSchema, TopicDocumentBlockSchema } from './topics'

/**
 * Portable document contract (docs/design/new-document-panel.md,
 * docs/design/llm-call-states.md §Documents).
 *
 * One file per document: `profiles/<id>/documents/<documentId>.json`.
 * `meta` is document identity and the per-essay practice minimum; `working` is the live
 * TipTap draft — regular editing touches only this field — and `versions` is
 * the immutable review snapshots' slot. #20 owns the version record shape;
 * this contract only reserves the array.
 */
export const DOCUMENT_SCHEMA_VERSION = 1

/** Per-essay practice minimum, independent of the profile level (#19). */
export const DOCUMENT_TARGET_MIN = 20
export const DOCUMENT_TARGET_MAX = 2000
export const DOCUMENT_TARGET_STEP = 10

export const DOCUMENT_TITLE_MAX = 120

/** Settled fallback title (#19); the renderer localizes its own default. */
export const UNTITLED_DOCUMENT_TITLE = '无标题'

/** ISO timestamp, e.g. `2026-11-21T08:00:00.000Z`. */
export const DocumentTimestampSchema = z.iso.datetime()
export type DocumentTimestamp = z.infer<typeof DocumentTimestampSchema>

export const DocumentKindSchema = z.enum(['free', 'practice'])
export type DocumentKind = z.infer<typeof DocumentKindSchema>

/** Per-writing reasoning effort; absent means the connection/provider default. */
export const REASONING_EFFORTS = ['low', 'medium', 'high'] as const
export const ReasoningEffortSchema = z.enum(REASONING_EFFORTS)
export type ReasoningEffort = z.infer<typeof ReasoningEffortSchema>

export const DocumentTargetSchema = z
  .number()
  .int()
  .min(DOCUMENT_TARGET_MIN)
  .max(DOCUMENT_TARGET_MAX)

/**
 * TipTap JSON, portable into the renderer and main. Kept structurally
 * compatible with TipTap's `JSONContent` without importing TipTap here.
 */
export interface TipTapMark {
  type: string
  attrs?: Record<string, unknown>
}

export interface TipTapNode {
  type?: string
  attrs?: Record<string, unknown>
  content?: TipTapNode[]
  marks?: TipTapMark[]
  text?: string
}

export interface TipTapDocument {
  type: 'doc'
  content?: TipTapNode[]
}

export const TipTapNodeSchema: z.ZodType<TipTapNode> = z.lazy(() =>
  z.object({
    type: z.string().optional(),
    attrs: z.record(z.string(), z.unknown()).optional(),
    content: z.array(TipTapNodeSchema).optional(),
    marks: z
      .array(
        z.object({
          type: z.string(),
          attrs: z.record(z.string(), z.unknown()).optional()
        })
      )
      .optional(),
    text: z.string().optional()
  })
)

export const TipTapDocumentSchema = z.object({
  type: z.literal('doc'),
  content: z.array(TipTapNodeSchema).optional()
})

/** A blank draft: one empty paragraph, so the caret has somewhere to land. */
export function emptyWorkingDocument(): TipTapDocument {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

export const DocumentMetaSchema = z.object({
  /** Resolved at creation; an empty panel title becomes `无标题`. */
  title: z.string().trim().min(1).max(DOCUMENT_TITLE_MAX),
  kind: DocumentKindSchema,
  /** Set by the topic handoff (#26); absent on free writing. */
  scenarioId: ScenarioIdSchema.optional(),
  targetWords: DocumentTargetSchema,
  /** Counting class; the UI labels Korean character counts as 자. */
  unit: z.enum(TARGET_UNITS),
  /** Present on a practice document created from a topic (#26). */
  topic: TopicDocumentBlockSchema.optional(),
  /** Per-writing override; absent means the app-level connection's model. */
  modelId: z.string().trim().min(1).optional(),
  /** Per-writing reasoning effort; absent means the provider's own default. */
  effort: ReasoningEffortSchema.optional(),
  createdAt: DocumentTimestampSchema,
  updatedAt: DocumentTimestampSchema
})
export type DocumentMeta = z.infer<typeof DocumentMetaSchema>

/**
 * One reviewed text together with its report
 * (docs/design/llm-call-states.md:76-83). Every version is self-contained —
 * its own text, word count, issues, summary, and level impression — so a report
 * never floats over text it was not computed on. Addressed in the journal by
 * `documentVersionId`; never individually deleted.
 */
export const DocumentVersionSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  reviewedAt: DocumentTimestampSchema,
  /** The immutable plain text the report was computed on. */
  text: z.string(),
  issues: z.array(IssueSchema),
  summaryL1: z.string().trim().min(1).max(200),
  estimatedLevel: LevelRefSchema,
  wordCount: z.number().int().nonnegative(),
  /** The modelId at review time. */
  model: z.string().min(1),
  /** The reasoning effort at review time, when this writing set one. */
  effort: ReasoningEffortSchema.optional(),
  /** Run duration; provenance for Settings' log row. */
  elapsedMs: z.number().int().nonnegative(),
  /**
   * Per-issue follow-up threads. Optional so documents written before the
   * feature still parse; an unchanged re-review keeps threads for preserved
   * issue ids and a changed draft starts a new version with none.
   */
  discussions: IssueDiscussionsSchema.optional()
})
export type DocumentVersion = z.infer<typeof DocumentVersionSchema>

export const DocumentSchema = z.object({
  schemaVersion: z.literal(DOCUMENT_SCHEMA_VERSION),
  id: z.string().min(1),
  meta: DocumentMetaSchema,
  working: TipTapDocumentSchema,
  versions: z.array(DocumentVersionSchema)
})
export type Document = z.infer<typeof DocumentSchema>

/** What the panel sends to `documents:create`; main owns id, unit and time. */
export const DocumentCreateDraftSchema = z.object({
  /** Empty or omitted resolves to the untitled default. */
  title: z.string().trim().max(DOCUMENT_TITLE_MAX).optional(),
  kind: DocumentKindSchema,
  scenarioId: ScenarioIdSchema.optional(),
  targetWords: DocumentTargetSchema
})
export type DocumentCreateDraft = z.infer<typeof DocumentCreateDraftSchema>

/**
 * `documents:openOrCreateFromTopic` (#26). The panel's final title and target
 * travel with the candidate the user chose; main owns the document id, unit,
 * topic block's `generatedAt`, and every timestamp. The request is idempotent
 * for `(profileId, candidate.key)`.
 */
export const DocumentFromTopicDraftSchema = z
  .object({
    /** The panel's final title; empty or omitted resolves to 无标题. */
    title: z.string().trim().max(DOCUMENT_TITLE_MAX).optional(),
    /** The panel's final practice minimum, not the candidate's suggested one. */
    targetWords: DocumentTargetSchema,
    /** The chosen candidate; its prompt and why are metadata, never content. */
    candidate: TopicCandidateSchema,
    /** The batch's createdAt, stored as the topic block's `generatedAt`. */
    generatedAt: DocumentTimestampSchema
  })
  .strict()
export type DocumentFromTopicDraft = z.infer<typeof DocumentFromTopicDraftSchema>

/** A list row: identity plus the live count #26 needs for `已开始 · N 词`. */
export interface DocumentSummary {
  id: string
  meta: DocumentMeta
  wordCount: number
  /** History keeps a reviewed document even when its current draft is cleared. */
  hasVersions: boolean
}

/**
 * The writing footer's run configuration. Null clears an override and returns
 * that field to the app-level connection/provider default.
 */
export const DocumentRunSettingsSchema = z
  .object({
    modelId: z.string().trim().min(1).nullable(),
    effort: ReasoningEffortSchema.nullable()
  })
  .strict()
export type DocumentRunSettings = z.infer<typeof DocumentRunSettingsSchema>

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'codeBlock'])

function inlineText(node: TipTapNode): string {
  if (typeof node.text === 'string') return node.text
  if (node.type === 'hardBreak') return '\n'
  return (node.content ?? []).map(inlineText).join('')
}

/**
 * Plain text of a TipTap document, used for word counts and version snapshots.
 * Block content is newline-joined so the last word of one paragraph is never
 * fused with the first word of the next; inline marks are flattened.
 */
export function extractTextFromTipTap(node: TipTapDocument | TipTapNode | null): string {
  if (!node) return ''

  let text = ''
  for (const child of node.content ?? []) {
    text += inlineText(child)
    if (child.type !== undefined && BLOCK_TYPES.has(child.type)) text += '\n'
  }
  return text.replace(/\n+$/, '')
}

/**
 * Clamps a typed or stepped custom minimum into the settled 20-2000 range at
 * whole units. A non-numeric field falls back to the minimum.
 */
export function clampDocumentTarget(value: number): number {
  if (!Number.isFinite(value)) return DOCUMENT_TARGET_MIN
  return Math.min(DOCUMENT_TARGET_MAX, Math.max(DOCUMENT_TARGET_MIN, Math.round(value)))
}

/**
 * `词` splits on whitespace; `字` counts non-whitespace code points. Mixed
 * scripts are counted by the target's class, not by inspecting each run.
 */
export function countWritingUnits(text: string, unit: TargetUnit): number {
  if (unit === 'word') {
    const trimmed = text.trim()
    return trimmed ? trimmed.split(/\s+/).length : 0
  }
  return Array.from(text).filter((character) => !/\s/u.test(character)).length
}
