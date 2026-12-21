import { z } from 'zod'
import { IssueDiscussionsSchema } from './discussion'
import {
  IssueSchema,
  ImprovementSchema,
  ReviewKindSchema,
  ReviewModeSchema,
  type ReviewKind,
  type ReviewMode
} from './feedback'
import { LevelRefSchema } from './levels'
import { TARGET_UNITS, type TargetUnit } from './languages'
import { ReasoningEffortSchema } from './model-efforts'
import { ScenarioIdSchema } from './scenarios'
import { TOPIC_PROMPT_MAX, TopicCandidateSchema, TopicDocumentBlockSchema } from './topics'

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
export const DocumentVersionSchema = z
  .object({
    id: z.string().min(1),
    documentId: z.string().min(1),
    reviewedAt: DocumentTimestampSchema,
    /**
     * Absent on legacy versions: those are full correctness reviews. Absent is
     * never rewritten on disk, so old documents keep parsing byte-for-byte.
     */
    mode: ReviewModeSchema.optional(),
    /** Correctness only; absent means a full review. */
    reviewKind: ReviewKindSchema.optional(),
    /** The prior correctness version a revision check was compared against. */
    revisionOf: z.string().min(1).optional(),
    /** The immutable plain text the report was computed on. */
    text: z.string(),
    issues: z.array(IssueSchema),
    /** Prior issues the revision check found resolved; history only. */
    resolvedIssues: z.array(IssueSchema).optional(),
    /** Required for correctness versions; absent on an improvement. */
    summaryL1: z.string().trim().min(1).max(200).optional(),
    /** Required for correctness versions; absent on an improvement. */
    estimatedLevel: LevelRefSchema.optional(),
    wordCount: z.number().int().nonnegative(),
    /** The modelId at review time. */
    model: z.string().min(1),
    /** The app-wide reasoning effort at review time, when one was configured. */
    effort: ReasoningEffortSchema.optional(),
    /** Run duration; provenance for Settings' log row. */
    elapsedMs: z.number().int().nonnegative(),
    /**
     * Per-issue follow-up threads. Optional so documents written before the
     * feature still parse; an unchanged re-review keeps threads for preserved
     * issue ids and a changed draft starts a new version with none.
     */
    discussions: IssueDiscussionsSchema.optional(),
    /** Mode 2's copyable exemplar and L1 teaching notes; never auto-applied. */
    improvement: ImprovementSchema.optional()
  })
  .superRefine((version, ctx) => {
    if (reviewModeOf(version) === 'improvement') {
      if (!version.improvement) {
        ctx.addIssue({
          code: 'custom',
          message: 'an improvement version needs its improvement payload',
          path: ['improvement']
        })
      }
      if (version.issues.length > 0) {
        ctx.addIssue({
          code: 'custom',
          message: 'an improvement version never carries issues',
          path: ['issues']
        })
      }
      if (version.reviewKind !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'an improvement version is not a correctness review',
          path: ['reviewKind']
        })
      }
      if (version.resolvedIssues !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'an improvement version never resolves correctness issues',
          path: ['resolvedIssues']
        })
      }
      return
    }

    if (!version.summaryL1) {
      ctx.addIssue({
        code: 'custom',
        message: 'a correctness version needs its summary',
        path: ['summaryL1']
      })
    }
    if (!version.estimatedLevel) {
      ctx.addIssue({
        code: 'custom',
        message: 'a correctness version needs its level impression',
        path: ['estimatedLevel']
      })
    }
    if (version.improvement !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'a correctness version never carries an improvement',
        path: ['improvement']
      })
    }
    if (version.reviewKind === 'revision' && version.revisionOf === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'a revision check needs the prior version id',
        path: ['revisionOf']
      })
    }
    if (version.reviewKind !== 'revision' && version.revisionOf !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'only a revision check names a prior version',
        path: ['revisionOf']
      })
    }
    if (version.reviewKind !== 'revision' && version.resolvedIssues !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'only a revision check resolves prior issues',
        path: ['resolvedIssues']
      })
    }
  })
export type DocumentVersion = z.infer<typeof DocumentVersionSchema>

/** Absent mode on a legacy version means a full correctness review. */
export function reviewModeOf(version: Pick<DocumentVersion, 'mode'>): ReviewMode {
  return version.mode ?? 'correctness'
}

/** Absent kind on a legacy version means a full review. */
export function reviewKindOf(version: Pick<DocumentVersion, 'reviewKind'>): ReviewKind {
  return version.reviewKind ?? 'full'
}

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

/**
 * `documents:createFromOwnTopic`: the learner's own topic (自拟题目). The prompt
 * is required and becomes the fixed topic block; main owns the document id,
 * unit, the `own-…` topic key, and every timestamp. The title is optional and
 * resolves to 无标题 when empty, like every other creation path.
 */
export const OwnTopicDraftSchema = z
  .object({
    /** The panel's title; empty or omitted resolves to 无标题. */
    title: z.string().trim().max(DOCUMENT_TITLE_MAX).optional(),
    /** The learner-authored assignment; required, metadata never content. */
    prompt: z.string().trim().min(1).max(TOPIC_PROMPT_MAX),
    /** The panel's final practice minimum. */
    targetWords: DocumentTargetSchema
  })
  .strict()
export type OwnTopicDraft = z.infer<typeof OwnTopicDraftSchema>

/** A list row: identity plus the live count #26 needs for `已开始 · N 词`. */
export interface DocumentSummary {
  id: string
  meta: DocumentMeta
  wordCount: number
  /** History keeps a reviewed document even when its current draft is cleared. */
  hasVersions: boolean
}

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'codeBlock'])

function inlineText(node: TipTapNode): string {
  if (typeof node.text === 'string') return node.text
  if (node.type === 'hardBreak') return '\n'
  const text = (node.content ?? []).map(inlineText).join('')
  return node.type !== undefined && BLOCK_TYPES.has(node.type) ? `${text}\n` : text
}

/**
 * Plain text of a TipTap document, used for word counts and version snapshots.
 * Block content is newline-joined at every depth, so the last word of one
 * paragraph is never fused with the first word of the next; inline marks are
 * flattened.
 */
export function extractTextFromTipTap(node: TipTapDocument | TipTapNode | null): string {
  if (!node) return ''

  let text = ''
  for (const child of node.content ?? []) text += inlineText(child)
  return text.replace(/\n+$/, '')
}

/** One clone of a block for each run between its inline hard breaks. */
function splitBlockAtHardBreaks(node: TipTapNode, content: readonly TipTapNode[]): TipTapNode[] {
  const segments: TipTapNode[][] = [[]]
  for (const child of content) {
    if (child.type === 'hardBreak') segments.push([])
    else segments[segments.length - 1]!.push(child)
  }

  return segments.map((segment) => {
    const next: TipTapNode = { ...node }
    if (segment.length > 0) next.content = segment
    else delete next.content
    return next
  })
}

/** Recursively splits one node, keeping every other property as it was. */
function splitNodeAtHardBreaks(node: TipTapNode): TipTapNode[] {
  if (!node.content) return [{ ...node }]

  const content: TipTapNode[] = []
  for (const child of node.content) {
    if (child.type === 'hardBreak') content.push({ ...child })
    else content.push(...splitNodeAtHardBreaks(child))
  }

  if (!content.some((child) => child.type === 'hardBreak')) return [{ ...node, content }]
  return splitBlockAtHardBreaks(node, content)
}

/**
 * Turns every inline `hardBreak` into a real paragraph boundary, recursively
 * and idempotently. Enter is the one user-facing way to start a new writing
 * block, so drafts written before that rule must not keep invisible line-break
 * nodes. Text, marks, attrs, nesting, node order, and every field outside the
 * working document stay exactly as they were.
 */
export function normalizeTipTapHardBreaks(document: TipTapDocument): TipTapDocument {
  const content: TipTapNode[] = []
  for (const child of document.content ?? []) {
    if (child.type === 'hardBreak') content.push({ type: 'paragraph' })
    else content.push(...splitNodeAtHardBreaks(child))
  }
  return {
    ...document,
    ...(document.content !== undefined ? { content } : {})
  }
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
