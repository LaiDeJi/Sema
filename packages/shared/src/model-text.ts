import { z } from 'zod'
import { countWritingUnits } from './documents'
import { IMPROVEMENT_NOTE_MAX_CHARS, IMPROVEMENT_TEXT_MAX_CHARS } from './feedback'
import { isLanguageLabel, isPlaceholderFeedbackText } from './feedback-language'
import { searchable, quotedFragments } from './improvement-quotes'
import { orderImprovementNotes } from './improvement-order'
import { LanguageIdSchema, TARGET_UNITS, VarietyIdSchema, type TargetUnit } from './languages'
import { LevelRefSchema } from './levels'
import { ReasoningEffortSchema } from './model-efforts'
import { RunFailureSchema, RUN_STATUSES } from './run'
import { TopicDocumentBlockSchema } from './topics'

/**
 * A topic's durable model text (docs/design/model-text.md, ADR-0011): one
 * complete model text written at the goal level answering a topic
 * assignment, written without looking at any learner draft, plus a few L1
 * teaching notes. It is keyed by
 * `(profileId, topic.key)`, survives restarts, and never becomes a document
 * version, a journal event, or an applied rewrite.
 */
export const MODEL_TEXT_MAX_CHARS = IMPROVEMENT_TEXT_MAX_CHARS
export const MODEL_NOTE_MAX_CHARS = IMPROVEMENT_NOTE_MAX_CHARS

const ModelNoteSchema = z
  .string()
  .trim()
  .min(1)
  .max(MODEL_NOTE_MAX_CHARS)
  .describe('A concrete teaching note in the learner’s first language.')

/** What the model writes: the complete text and its teaching notes. No issues. */
export const ModelTextOutputSchema = z
  .object({
    modelText: z
      .string()
      .trim()
      .min(1)
      .max(MODEL_TEXT_MAX_CHARS)
      .describe(
        'The complete model text written at the goal level, answering the topic assignment, in the target language and written variety.'
      ),
    notesL1: z
      .array(ModelNoteSchema)
      .describe(
        'A few high-value teaching notes in the learner’s first language, ordered by where each discussed choice appears in the model text.'
      )
  })
  .strict()
export type ModelTextOutput = z.infer<typeof ModelTextOutputSchema>

/** The generation basis stored for provenance only; it never marks a model stale. */
export const ModelTextBasisSchema = z
  .object({
    l1: LanguageIdSchema,
    targetLanguage: LanguageIdSchema,
    targetVariety: VarietyIdSchema.optional(),
    unit: z.enum(TARGET_UNITS),
    /** The practice target the model was asked to aim at. */
    targetWords: z.number().int().min(20).max(2000)
  })
  .strict()
export type ModelTextBasis = z.infer<typeof ModelTextBasisSchema>

/** One stored model text: the topic snapshot it answers plus run provenance. */
export const ModelTextSchema = z
  .object({
    topicKey: z.string().trim().min(1).max(120),
    /** The topic snapshot at generation time; the model follows it, not a draft. */
    topic: TopicDocumentBlockSchema,
    text: z.string().trim().min(1),
    notesL1: z.array(ModelNoteSchema),
    /** Notes withheld because their quotes do not occur in the model text. */
    notesWithheld: z.number().int().nonnegative().optional(),
    /** The profile's goal level at generation time. */
    goalLevel: LevelRefSchema,
    /** Optional learner guidance for this generation; absent when there was none. */
    guidance: z.string().trim().min(1).max(200).optional(),
    model: z.string().min(1),
    effort: ReasoningEffortSchema.optional(),
    generatedAt: z.iso.datetime(),
    promptVersion: z.string().min(1),
    basis: ModelTextBasisSchema
  })
  .strict()
export type ModelText = z.infer<typeof ModelTextSchema>

/**
 * One model-text run in the shared envelope: status, elapsed, slow flag, a
 * renderer-safe failure, and the settled model. There is deliberately no
 * partial-text field, so nothing renders before the one settle.
 */
export const ModelTextRunStateSchema = z
  .object({
    runId: z.string().min(1),
    profileId: z.string().min(1),
    topicKey: z.string().min(1),
    status: z.enum(RUN_STATUSES),
    elapsedMs: z.number().int().nonnegative(),
    slow: z.boolean(),
    failure: RunFailureSchema.nullable(),
    model: ModelTextSchema.nullable(),
    /** The guidance this run started with, so a failure retry reuses the snapshot. */
    guidance: z.string().trim().min(1).max(200).optional(),
    /**
     * Provider done, durable write in flight: Cancel no longer applies
     * (the Topics frame's settling marker), so the pane withdraws it.
     */
    settling: z.boolean().optional()
  })
  .strict()
export type ModelTextRunState = z.infer<typeof ModelTextRunStateSchema>

/** The learner's typed reproduction reaching main: bounded like the scratch editor. */
export const ModelAttemptSchema = z.string().trim().min(1).max(MODEL_TEXT_MAX_CHARS)

/** The typing-practice note: one short L1 note, never a rewrite or a verdict. */
export const ModelAttemptNoteOutputSchema = z
  .object({
    noteL1: z
      .string()
      .trim()
      .min(1)
      .max(MODEL_NOTE_MAX_CHARS)
      .describe('One short note in the learner’s first language about the learner’s version.')
  })
  .strict()
export type ModelAttemptNoteOutput = z.infer<typeof ModelAttemptNoteOutputSchema>

export interface ModelTextAssessmentInput {
  text: string
  notesL1: readonly string[]
  unit: TargetUnit
  targetWords?: number
}

export interface ModelTextDroppedNote {
  index: number
  reason: string
}

export interface ModelTextAssessment {
  complete: boolean
  /** Fatal field-like reasons; never learner-facing prose. */
  reasons: string[]
  /** Notes to withhold; they never make the model text itself fatal. */
  droppedNotes: ModelTextDroppedNote[]
}

/** Only substantial quoted phrases are checked; short L1 grammar terms pass. */
const MIN_QUOTED_FRAGMENT_CHARS = 8
/** A model far below the topic target is an excerpt, not a complete answer. */
export const MODEL_TEXT_MIN_TARGET_RATIO = 0.35
/** A model far beyond the topic target is not answering this assignment. */
export const MODEL_TEXT_MAX_TARGET_RATIO = 3.5

function missingQuotedFragments(note: string, model: string): string[] {
  return quotedFragments(note, {
    maxChars: 120,
    minNonSpaceChars: MIN_QUOTED_FRAGMENT_CHARS
  }).filter((fragment) => !model.includes(fragment))
}

/**
 * The completeness guard for a topic model text, analogous to the improvement
 * guard (docs/design/feedback-studio.md) but with no learner draft: plausibility
 * is judged against the topic's target length. A fatal reason questions the
 * text itself; a bad note is withheld alone, exactly as a note quoting absent
 * improvement text is.
 */
export function assessModelText(input: ModelTextAssessmentInput): ModelTextAssessment {
  const reasons: string[] = []
  const droppedNotes: ModelTextDroppedNote[] = []
  const text = input.text.trim()
  const model = searchable(input.text)

  if (text.length === 0) {
    reasons.push('empty')
  } else if (isPlaceholderFeedbackText(input.text) || isLanguageLabel(input.text)) {
    reasons.push('placeholder')
  } else {
    const units = countWritingUnits(input.text, input.unit)
    const target = input.targetWords ?? 0
    const minimum = target > 0 ? Math.max(10, Math.floor(target * MODEL_TEXT_MIN_TARGET_RATIO)) : 10
    if (units < minimum) reasons.push('too-short')
    if (target > 0 && units > target * MODEL_TEXT_MAX_TARGET_RATIO) reasons.push('too-long')
  }

  input.notesL1.forEach((note, index) => {
    if (isPlaceholderFeedbackText(note) || isLanguageLabel(note)) {
      droppedNotes.push({ index, reason: `notesL1.${index}.placeholder` })
    } else if (missingQuotedFragments(note, model).length > 0) {
      droppedNotes.push({ index, reason: `notesL1.${index}.quote-not-found` })
    }
  })

  return { complete: reasons.length === 0, reasons, droppedNotes }
}

/**
 * True when the model text or a note sits exactly at its validation cap: an
 * endpoint enforcing `maxLength` as a generation cap hard-cuts there (ADR-0006),
 * so such a result is corrupt and must be rejected, never stored.
 */
export function modelTextHitLengthCap(text: string, notesL1: readonly string[]): boolean {
  return (
    text.length >= MODEL_TEXT_MAX_CHARS ||
    notesL1.some((note) => note.length >= MODEL_NOTE_MAX_CHARS)
  )
}

/** Essay order for teaching notes: the earliest quoted passage anchors each note. */
export function orderModelNotes(input: { text: string; notesL1: readonly string[] }): string[] {
  return orderImprovementNotes({ sourceText: '', improvedText: input.text, notesL1: input.notesL1 })
}
