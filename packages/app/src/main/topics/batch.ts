import {
  TopicBatchSchema,
  TopicCandidateSchema,
  buildTopicBatchMessages,
  normalizeTopicText,
  planTopicSlots,
  resolveTargetVariety,
  suggestedPracticeMinimum,
  targetUnit,
  topicDraftHitLengthCap,
  topicRefinementOf,
  type ProfileScenario,
  type ProfileSettings,
  type TopicBasis,
  type TopicBasisScenario,
  type TopicBatch,
  type TopicCandidate,
  type TopicFocus,
  type TopicGenerateRequest,
  type TopicGenerationOutput,
  type TopicSlotPlan
} from '@sema/shared'

/**
 * Main's topic batch builder (docs/design/topics.md).
 *
 * The row plan is main's: a default batch spreads the profile's scenarios and
 * the journal's top categories, and a reroll keeps its row's slot. The model
 * writes the title, prompt, why-line, and required example opening; main
 * attaches the stable key, scenario, focus, level target, and resolved variety.
 */
export interface PrepareTopicBatchInput {
  profile: ProfileSettings
  /** The canonical 8-week read: names + counts, highest count first. */
  topCategories: readonly TopicFocus[]
  /** Distinct topic keys already stored on practice documents. */
  usedTopicKeys: readonly string[]
  /** Recent used titles, for the "do not repeat" list. */
  usedTopicTitles: readonly string[]
  /** Used topic prompts, for the duplicate guard only. */
  usedTopicPrompts: readonly string[]
  /** Keys of the candidates currently visible. */
  currentKeys: readonly string[]
  /** Prompts of those visible candidates, resolved by main. */
  currentPrompts: readonly string[]
  request: TopicGenerateRequest
  now: string
  newBatchId: () => string
  newCandidateKey: () => string
}

export interface PreparedTopicBatch {
  profile: ProfileSettings
  request: TopicGenerateRequest
  basis: TopicBasis
  slots: TopicSlotPlan[]
  /** What the prompt shows as already on screen. */
  excludePrompts: string[]
  usedTopicKeys: ReadonlySet<string>
  usedTopicPrompts: readonly string[]
  now: string
  newBatchId: () => string
  newCandidateKey: () => string
  prompt: { system: string; prompt: string }
}

const AVOID_TITLE_LIMIT = 12

function basisScenarios(scenarios: readonly ProfileScenario[]): TopicBasisScenario[] {
  return scenarios.map((scenario) =>
    scenario.kind === 'preset'
      ? { kind: 'preset' as const, id: scenario.id }
      : { kind: 'custom' as const, text: scenario.text }
  )
}

function topFocusCategories(categories: readonly TopicFocus[], limit = 3): TopicFocus[] {
  const seen = new Set<string>()
  const result: TopicFocus[] = []
  for (const entry of categories) {
    const category = entry.category.trim()
    if (category.length === 0 || seen.has(category) || entry.count <= 0) continue
    seen.add(category)
    result.push({ category, count: entry.count })
    if (result.length >= limit) break
  }
  return result
}

export function prepareTopicBatch(input: PrepareTopicBatchInput): PreparedTopicBatch {
  const scenarios = basisScenarios(input.profile.scenarios)
  const topCategories = topFocusCategories(input.topCategories)
  const targetWords = suggestedPracticeMinimum(
    input.profile.level.framework,
    input.profile.level.level
  )
  const unit = targetUnit(input.profile.targetLanguage)
  const targetVariety = resolveTargetVariety(
    input.profile.targetLanguage,
    input.profile.targetVariety
  )
  const refinement = topicRefinementOf(input.request)
  const slots = planTopicSlots({
    count: input.request.count,
    scenarios,
    topCategories,
    ...(input.request.scenarioId !== undefined ? { scenarioId: input.request.scenarioId } : {}),
    ...(input.request.scenarioLabel !== undefined
      ? { scenarioLabel: input.request.scenarioLabel }
      : {}),
    ...(input.request.focusCategory !== undefined
      ? { focusCategory: input.request.focusCategory }
      : {}),
    ...(input.request.request !== undefined ? { request: true } : {})
  })
  const basis: TopicBasis = {
    level: input.profile.level,
    l1: input.profile.l1,
    targetLanguage: input.profile.targetLanguage,
    ...(targetVariety !== undefined ? { targetVariety } : {}),
    targetWords,
    unit,
    scenarios,
    topCategories,
    usedTopicCount: new Set(input.usedTopicKeys).size,
    refinement
  }

  const prompt = buildTopicBatchMessages({
    l1: input.profile.l1,
    targetLanguage: input.profile.targetLanguage,
    ...(targetVariety !== undefined ? { targetVariety } : {}),
    level: input.profile.level,
    targetWords,
    unit,
    scenarios,
    slots,
    topCategories,
    usedTopicCount: new Set(input.usedTopicKeys).size,
    avoidTitles: input.usedTopicTitles.slice(0, AVOID_TITLE_LIMIT),
    excludePrompts: [
      ...input.currentPrompts,
      ...input.usedTopicPrompts.slice(0, AVOID_TITLE_LIMIT)
    ],
    refinement,
    journalEmpty: topCategories.length === 0
  })

  return {
    profile: input.profile,
    request: input.request,
    basis,
    slots,
    excludePrompts: [...input.currentPrompts, ...input.usedTopicPrompts],
    usedTopicKeys: new Set(input.usedTopicKeys),
    usedTopicPrompts: input.usedTopicPrompts,
    now: input.now,
    newBatchId: input.newBatchId,
    newCandidateKey: input.newCandidateKey,
    prompt
  }
}

function modelScenario(
  draft: { scenarioId?: TopicCandidate['scenarioId'] | null },
  profile: ProfileSettings
): TopicCandidate['scenarioId'] | undefined {
  if (!draft.scenarioId) return undefined
  const offered = profile.scenarios.some(
    (scenario) => scenario.kind === 'preset' && scenario.id === draft.scenarioId
  )
  return offered ? draft.scenarioId : undefined
}

function candidateKey(prepared: PreparedTopicBatch, batchKeys: Set<string>): string {
  const excluded = new Set([...prepared.usedTopicKeys, ...prepared.request.excludeTopicKeys])
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const key = prepared.newCandidateKey()
    if (
      !excluded.has(key) &&
      !batchKeys.has(key) &&
      !prepared.request.excludeCurrentKeys.includes(key)
    ) {
      batchKeys.add(key)
      return key
    }
  }
  throw new Error('topic-key-collision')
}

/**
 * Turns the provider's drafts into one batch, or null for the 0-topic settle.
 * Duplicates of a visible or already-used prompt are dropped, never padded;
 * a shorter batch renders as returned. Main owns every identity field. A draft
 * that sits at a length cap is a silently cut answer and is dropped the same
 * way, never padded and never retried.
 */
export function finalizeTopicBatch(
  prepared: PreparedTopicBatch,
  output: TopicGenerationOutput
): TopicBatch | null {
  const drafts = output.candidates.slice(0, prepared.request.count)
  if (drafts.length === 0) return null

  const takenPrompts = new Set(
    [...prepared.excludePrompts, ...prepared.usedTopicPrompts].map(normalizeTopicText)
  )
  const batchKeys = new Set<string>()
  const candidates: TopicCandidate[] = []

  drafts.forEach((draft, index) => {
    if (topicDraftHitLengthCap(draft)) return
    const prompt = normalizeTopicText(draft.prompt)
    if (takenPrompts.has(prompt)) return
    takenPrompts.add(prompt)

    const slot = prepared.slots[index] ?? { scenario: null, focusCategory: null }
    const scenarioFields =
      slot.scenario?.kind === 'preset'
        ? { scenarioId: slot.scenario.id }
        : slot.scenario?.kind === 'custom'
          ? { scenarioLabel: slot.scenario.text }
          : (() => {
              const scenarioId = modelScenario(draft, prepared.profile)
              return scenarioId ? { scenarioId } : {}
            })()

    candidates.push(
      TopicCandidateSchema.parse({
        key: candidateKey(prepared, batchKeys),
        title: draft.title,
        prompt: draft.prompt,
        ...scenarioFields,
        ...(slot.focusCategory ? { focusCategory: slot.focusCategory } : {}),
        whyL1: draft.whyL1,
        starter: draft.starter,
        targetWords: prepared.basis.targetWords,
        unit: prepared.basis.unit
      })
    )
  })

  if (candidates.length === 0) return null

  return TopicBatchSchema.parse({
    id: prepared.newBatchId(),
    createdAt: prepared.now,
    basis: prepared.basis,
    candidates
  })
}
