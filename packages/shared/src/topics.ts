import { z } from 'zod'
import { LanguageIdSchema, VarietyIdSchema, TARGET_UNITS } from './languages'
import { LevelRefSchema } from './levels'
import { ScenarioIdSchema } from './scenarios'
import { RunFailureSchema, RUN_STATUSES } from './run'

/**
 * Topic generation contract (docs/design/topics.md).
 *
 * Main generates a batch from the profile, the journal's canonical 8-week top
 * categories, and the keys of practice documents that already used a topic.
 * The latest visible batch persists per profile so a restart shows it again;
 * a chosen topic also lives on its practice document's `meta.topic` block (#26).
 */
export const TOPIC_BATCH_SIZE = 3
export const TOPIC_REQUEST_MAX = 400
export const TOPIC_SCENARIO_LABEL_MAX = 30
export const TOPIC_FOCUS_MAX = 200
export const TOPIC_TITLE_MAX = 160
export const TOPIC_PROMPT_MAX = 1200
export const TOPIC_WHY_MAX = 400
export const TOPIC_STARTER_MAX = 500
/** The visible batch is at most three rows, so at most three current keys. */
export const TOPIC_CURRENT_KEYS_MAX = TOPIC_BATCH_SIZE
/** A profile cannot realistically own more practice topics than this. */
export const TOPIC_USED_KEYS_MAX = 1000

/**
 * The stable identity of one generated candidate. #26 stores this exact string
 * as `topic.key`, and the used-key exclusion reads it back from practice
 * documents. There is no second `id` field.
 */
export const TopicKeySchema = z.string().trim().min(1).max(120)

export const TopicStarterSchema = z
  .object({
    /** One example opening in the target language; read-only, never inserted. */
    text: z.string().trim().min(1).max(TOPIC_STARTER_MAX),
    /** The same sentence's meaning in the learner's first language. */
    glossL1: z.string().trim().min(1).max(TOPIC_STARTER_MAX)
  })
  .strict()
export type TopicStarter = z.infer<typeof TopicStarterSchema>

export const TopicCandidateSchema = z
  .object({
    key: TopicKeySchema,
    /** Target-language title; also the practice document's default title. */
    title: z.string().trim().min(1).max(TOPIC_TITLE_MAX),
    /** Target-language brief, never the document body. */
    prompt: z.string().trim().min(1).max(TOPIC_PROMPT_MAX),
    /** A preset scenario, or null/absent for a general topic. */
    scenarioId: ScenarioIdSchema.optional(),
    /** The custom profile scenario a candidate was shaped for, if any. */
    scenarioLabel: z.string().trim().min(1).max(TOPIC_SCENARIO_LABEL_MAX).optional(),
    /** One exact journal category, never a taxonomy label. */
    focusCategory: z.string().trim().min(1).max(TOPIC_FOCUS_MAX).optional(),
    /** One line in the learner's first language. */
    whyL1: z.string().trim().min(1).max(TOPIC_WHY_MAX),
    /** One example opening sentence for this topic; required for new topics. */
    starter: TopicStarterSchema,
    /** Sema's suggested practice minimum; the document stores the final one. */
    targetWords: z.number().int().min(20).max(2000),
    unit: z.enum(TARGET_UNITS)
  })
  .strict()
  .refine((value) => !(value.scenarioId && value.scenarioLabel), {
    message: 'A candidate names one scenario, preset or custom',
    path: ['scenarioLabel']
  })
export type TopicCandidate = z.infer<typeof TopicCandidateSchema>

/** Profile scenarios carried as data, so custom text survives the round trip. */
export const TopicBasisScenarioSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('preset'), id: ScenarioIdSchema }),
  z.object({
    kind: z.literal('custom'),
    text: z.string().trim().min(1).max(TOPIC_SCENARIO_LABEL_MAX)
  })
])
export type TopicBasisScenario = z.infer<typeof TopicBasisScenarioSchema>

/** The one refinement that produced a batch; shown in the expanded basis. */
export const TopicRefinementSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('scenario'), scenarioId: ScenarioIdSchema }),
  z.object({
    kind: z.literal('customScenario'),
    text: z.string().trim().min(1).max(TOPIC_SCENARIO_LABEL_MAX)
  }),
  z.object({ kind: z.literal('request'), text: z.string().trim().min(1).max(TOPIC_REQUEST_MAX) })
])
export type TopicRefinement = z.infer<typeof TopicRefinementSchema>

export const TopicFocusSchema = z
  .object({
    category: z.string().trim().min(1).max(TOPIC_FOCUS_MAX),
    count: z.number().int().positive()
  })
  .strict()
export type TopicFocus = z.infer<typeof TopicFocusSchema>

export const TopicBasisSchema = z
  .object({
    level: LevelRefSchema,
    l1: LanguageIdSchema,
    targetLanguage: LanguageIdSchema,
    /** The resolved written variety used for the target-language prose. */
    targetVariety: VarietyIdSchema.optional(),
    /** Sema's suggested practice minimum for every row in this batch. */
    targetWords: z.number().int().min(20).max(2000),
    unit: z.enum(TARGET_UNITS),
    /** The profile's scenarios in settings order; empty means general topics. */
    scenarios: z.array(TopicBasisScenarioSchema),
    /** The canonical 8-week read, highest count first, names + counts only. */
    topCategories: z.array(TopicFocusSchema).max(TOPIC_BATCH_SIZE),
    /** Distinct practice-document topic keys already used by this profile. */
    usedTopicCount: z.number().int().nonnegative(),
    refinement: TopicRefinementSchema.nullable()
  })
  .strict()
export type TopicBasis = z.infer<typeof TopicBasisSchema>

export const TopicBatchSchema = z
  .object({
    id: z.string().min(1),
    createdAt: z.iso.datetime(),
    basis: TopicBasisSchema,
    /** Returned order is display order; 1-2 rows are never padded. */
    candidates: z.array(TopicCandidateSchema).min(1).max(TOPIC_BATCH_SIZE)
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.candidates.map((candidate) => candidate.key)).size === value.candidates.length,
    { message: 'Candidate keys are unique inside one batch', path: ['candidates'] }
  )
export type TopicBatch = z.infer<typeof TopicBatchSchema>

/**
 * What Topics restores on mount. The visible batch is durable; the previous
 * batch is the same app session's one-step undo and is null after restart.
 */
export const TopicSurfaceSnapshotSchema = z
  .object({
    batch: TopicBatchSchema.nullable(),
    previousBatch: TopicBatchSchema.nullable(),
    /** False when the visible batch exists only in main's memory. */
    cacheSaved: z.boolean().optional()
  })
  .strict()
export type TopicSurfaceSnapshot = z.infer<typeof TopicSurfaceSnapshotSchema>

/**
 * The renderer sends ids, options, and the current batch's keys only. Profile
 * data, journal stats, and the user's sentences never cross this way; main
 * reads them itself.
 */
export const TopicGenerateRequestSchema = z
  .object({
    profileId: z.string().min(1),
    count: z.union([z.literal(1), z.literal(3)]),
    /** `调整`: one pinned preset scenario, or one free-text request, never both. */
    scenarioId: ScenarioIdSchema.optional(),
    request: z.string().trim().min(1).max(TOPIC_REQUEST_MAX).optional(),
    /** `换掉`: a custom scenario label carried by the visible row. */
    scenarioLabel: z.string().trim().min(1).max(TOPIC_SCENARIO_LABEL_MAX).optional(),
    /** `换掉`: the row's exact focus category. */
    focusCategory: z.string().trim().min(1).max(TOPIC_FOCUS_MAX).optional(),
    /** `换掉`: the visible row main replaces after the new candidate settles. */
    replaceIndex: z
      .number()
      .int()
      .min(0)
      .max(TOPIC_BATCH_SIZE - 1)
      .optional(),
    /** Keys of the candidates currently visible; main resolves their prompts. */
    excludeCurrentKeys: z.array(TopicKeySchema).max(TOPIC_CURRENT_KEYS_MAX).default([]),
    /** Every key main already read from practice documents, passed as a guard. */
    excludeTopicKeys: z.array(TopicKeySchema).max(TOPIC_USED_KEYS_MAX).default([])
  })
  .strict()
  .refine((value) => !(value.scenarioId && value.request), {
    message: 'A batch takes a scenario pin or a request, never both',
    path: ['request']
  })
  .refine((value) => !(value.scenarioLabel && value.request), {
    message: 'A batch takes a scenario pin or a request, never both',
    path: ['request']
  })
  .refine((value) => !(value.scenarioId && value.scenarioLabel), {
    message: 'A batch takes one scenario pin',
    path: ['scenarioLabel']
  })
  .refine((value) => value.focusCategory === undefined || value.count === 1, {
    message: 'A focus slot belongs to a single-row reroll',
    path: ['focusCategory']
  })
  .refine((value) => value.scenarioLabel === undefined || value.count === 1, {
    message: 'A custom scenario pin belongs to a single-row reroll',
    path: ['scenarioLabel']
  })
  .refine((value) => value.replaceIndex === undefined || value.count === 1, {
    message: 'A replacement row belongs to a single-row reroll',
    path: ['replaceIndex']
  })
export type TopicGenerateRequest = z.infer<typeof TopicGenerateRequestSchema>

/** `上一批` names the visible batch it expects, so a stale click is a no-op. */
export const TopicUndoRequestSchema = z
  .object({
    profileId: z.string().min(1),
    expectedVisibleBatchId: z.string().min(1)
  })
  .strict()
export type TopicUndoRequest = z.infer<typeof TopicUndoRequestSchema>

/** What the provider returns; main attaches keys, scenario slots, and targets. */
export const TopicGenerationDraftSchema = z
  .object({
    title: z.string().trim().min(1).max(TOPIC_TITLE_MAX),
    prompt: z.string().trim().min(1).max(TOPIC_PROMPT_MAX),
    whyL1: z.string().trim().min(1).max(TOPIC_WHY_MAX),
    /** Used only when the row has no scenario slot (a free-text refinement). */
    scenarioId: ScenarioIdSchema.nullish(),
    /** Required: one example opening sentence with its L1 gloss. */
    starter: TopicStarterSchema
  })
  .strict()

export const TopicGenerationOutputSchema = z
  .object({
    candidates: z.array(TopicGenerationDraftSchema).max(TOPIC_BATCH_SIZE)
  })
  .strict()
export type TopicGenerationOutput = z.infer<typeof TopicGenerationOutputSchema>

/** The model-authored fields that carry a length cap, in draft or candidate form. */
export type TopicCappedDraft = Pick<TopicCandidate, 'title' | 'prompt' | 'whyL1' | 'starter'>

/**
 * True when any model-authored field sits exactly at its validation cap. One
 * endpoint enforces a schema's `maxLength` as a generation cap: it hard-cuts
 * the text mid-word and still reports `stop`, so the cut passes `.max` and the
 * finish-length guard. Such a row is corrupt; drop it like a duplicate rather
 * than showing or saving it. Slot-assigned fields (`scenarioLabel`,
 * `focusCategory`) are main's own data and are never checked.
 */
export function topicDraftHitLengthCap(draft: TopicCappedDraft): boolean {
  const capped: ReadonlyArray<readonly [text: string, cap: number]> = [
    [draft.title, TOPIC_TITLE_MAX],
    [draft.prompt, TOPIC_PROMPT_MAX],
    [draft.whyL1, TOPIC_WHY_MAX],
    [draft.starter.text, TOPIC_STARTER_MAX],
    [draft.starter.glossL1, TOPIC_STARTER_MAX]
  ]
  return capped.some(([text, cap]) => text.length >= cap)
}

/**
 * One topic run in the shared envelope: status, elapsed, slow flag, a
 * renderer-safe failure, and the settled batch. There is deliberately no
 * partial candidate field, so nothing can render before the one settle.
 * `surface` is main's authoritative visible/previous pair on terminal states;
 * `settling` marks provider completion while the durable write is in flight;
 * `cacheSaved` is false when that write failed and the batch is session-only.
 */
export const TopicRunStateSchema = z
  .object({
    runId: z.string().min(1),
    profileId: z.string().min(1),
    status: z.enum(RUN_STATUSES),
    elapsedMs: z.number().int().nonnegative(),
    slow: z.boolean(),
    settling: z.boolean().optional(),
    cacheSaved: z.boolean().optional(),
    failure: RunFailureSchema.nullable(),
    batch: TopicBatchSchema.nullable(),
    surface: TopicSurfaceSnapshotSchema.optional()
  })
  .strict()
export type TopicRunState = z.infer<typeof TopicRunStateSchema>

/**
 * The practice document's stored topic block (#26). The prompt is metadata,
 * never TipTap content; the key is what freshness dedupes on.
 */
export const TopicDocumentBlockSchema = z
  .object({
    key: TopicKeySchema,
    title: z.string().trim().min(1).max(TOPIC_TITLE_MAX),
    prompt: z.string().trim().min(1).max(TOPIC_PROMPT_MAX),
    whyL1: z.string().trim().min(1).max(TOPIC_WHY_MAX),
    scenarioLabel: z.string().trim().min(1).max(TOPIC_SCENARIO_LABEL_MAX).optional(),
    focusCategory: z.string().trim().min(1).max(TOPIC_FOCUS_MAX).optional(),
    /** Optional for documents written before the example opening was required. */
    starter: TopicStarterSchema.optional(),
    generatedAt: z.iso.datetime()
  })
  .strict()
export type TopicDocumentBlock = z.infer<typeof TopicDocumentBlockSchema>

export function isTopicSettled(status: TopicRunState['status']): boolean {
  return status === 'settled' || status === 'settled-empty'
}

/** The refinement a request carries, in the basis' display shape. */
export function topicRefinementOf(request: TopicGenerateRequest): TopicRefinement | null {
  if (request.scenarioId) return { kind: 'scenario', scenarioId: request.scenarioId }
  if (request.scenarioLabel) return { kind: 'customScenario', text: request.scenarioLabel }
  if (request.request) return { kind: 'request', text: request.request }
  return null
}

export function sameTopicRefinement(
  left: TopicRefinement | null,
  right: TopicRefinement | null
): boolean {
  if (left === right) return true
  if (left === null || right === null || left.kind !== right.kind) return false
  if (left.kind === 'scenario' && right.kind === 'scenario') {
    return left.scenarioId === right.scenarioId
  }
  return 'text' in left && 'text' in right && left.text === right.text
}

/** `换掉` keeps the visible batch's identity and basis and replaces one row. */
export function replaceTopicCandidate(
  batch: TopicBatch,
  index: number,
  candidate: TopicCandidate
): TopicBatch {
  if (index < 0 || index >= batch.candidates.length) return batch
  return {
    ...batch,
    candidates: batch.candidates.map((entry, position) => (position === index ? candidate : entry))
  }
}

/**
 * Width-, case-, and whitespace-insensitive text used only for duplicate
 * checks. Display always keeps the model's exact wording.
 */
export function normalizeTopicText(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
}

export interface TopicSlotPlan {
  scenario: TopicBasisScenario | null
  focusCategory: string | null
}

export interface TopicSlotPlanInput {
  count: 1 | 3
  /** The profile's scenarios in settings order. */
  scenarios: readonly TopicBasisScenario[]
  /** The journal's top categories, highest count first. */
  topCategories: readonly { category: string }[]
  /** `调整` or `换掉`: one pinned preset scenario. */
  scenarioId?: z.infer<typeof ScenarioIdSchema>
  /** `换掉`: one pinned custom scenario label. */
  scenarioLabel?: string
  /** `换掉`: the visible row's focus. */
  focusCategory?: string
  /** A free-text refinement already carries its own form. */
  request?: boolean
}

/**
 * The row plan is main's, not the model's: a default three-row batch takes
 * three different scenarios and the top three categories in frequency order.
 * `换掉` reuses its row's exact slot; a pinned scenario keeps its form across
 * rows where the scenario permits it.
 */
export function planTopicSlots(input: TopicSlotPlanInput): TopicSlotPlan[] {
  const pinned: TopicBasisScenario | null = input.scenarioId
    ? { kind: 'preset', id: input.scenarioId }
    : input.scenarioLabel
      ? { kind: 'custom', text: input.scenarioLabel.trim() }
      : null
  const scenarioPool: readonly TopicBasisScenario[] = pinned
    ? [pinned]
    : input.request
      ? []
      : input.scenarios
  const focusPool = input.topCategories

  return Array.from({ length: input.count }, (_, index) => {
    const scenario = scenarioPool.length > 0 ? scenarioPool[index % scenarioPool.length]! : null
    const focusCategory =
      input.focusCategory ??
      (focusPool.length > 0 ? focusPool[index % focusPool.length]!.category : null)
    return { scenario, focusCategory }
  })
}
