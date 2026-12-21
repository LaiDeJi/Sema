import {
  SCENARIOS,
  TOPIC_STARTER_MAX,
  type DocumentSummary,
  type TargetUnit,
  type TopicBatch,
  type TopicCandidate,
  type TopicDocumentBlock,
  type TopicGenerateRequest,
  type TopicRefinement,
  type TopicRunState
} from '@sema/shared'
import type { NewDocumentPrefill } from '../components/studio/new-document-panel'

/**
 * The topics surface's visible state (docs/design/topics.md:14-46).
 *
 * Main owns the durable latest batch and every visible row transition. The
 * renderer hydrates it on mount, shows Generate when it does not exist, and
 * sends only ids, options, the replacement row, and current keys.
 */
export type TopicRunMode = 'initial' | 'reroll-one' | 'reroll-all'

export interface TopicSurfaceState {
  batch: TopicBatch | null
  refinement: TopicRefinement | null
  run: TopicRunState | null
  mode: TopicRunMode
  /** A start rejected before a run (missing connection): blocked, not failed. */
  blocked: boolean
  /** Main is still returning the saved batch and live run for this profile. */
  loading: boolean
  /** False when the visible batch exists only in memory, not on disk. */
  cacheSaved: boolean
}

export const initialTopicSurfaceState: TopicSurfaceState = {
  batch: null,
  refinement: null,
  run: null,
  mode: 'initial',
  blocked: false,
  loading: false,
  cacheSaved: true
}

export type TopicSurfaceAction =
  | { type: 'start'; mode: TopicRunMode }
  | { type: 'run'; run: TopicRunState }
  | {
      type: 'restore'
      batch: TopicBatch | null
      cacheSaved?: boolean
      run: TopicRunState | null
      /** The reroll mode and refinement survive a remount mid-run. */
      mode?: TopicRunMode
      refinement?: TopicRefinement | null
    }
  | { type: 'refinement'; refinement: TopicRefinement | null }
  | { type: 'view'; mode: TopicRunMode; refinement: TopicRefinement | null }
  | { type: 'blocked' }

/**
 * A terminal run is applied once. Main broadcasts the transition and the
 * invoke response carries the same state; a late duplicate must not version a
 * batch twice or resurrect a cancelled one.
 */
function applyRun(state: TopicSurfaceState, run: TopicRunState): TopicSurfaceState {
  if (
    state.run?.runId === run.runId &&
    state.run.status !== 'running' &&
    run.status !== 'running'
  ) {
    return state
  }

  if (run.status === 'running') {
    return { ...state, run, blocked: false, loading: false }
  }

  // Main owns the visible transition. The terminal state carries its
  // post-settle surface, including row merges and failures.
  if (run.surface) {
    const batch = run.surface.batch
    return {
      ...state,
      run,
      blocked: false,
      loading: false,
      batch,
      refinement: batch?.basis.refinement ?? state.refinement,
      cacheSaved: run.cacheSaved ?? run.surface.cacheSaved ?? state.cacheSaved,
      mode: 'initial'
    }
  }

  return { ...state, run, blocked: false, loading: false, mode: 'initial' }
}

export function topicSurfaceReducer(
  state: TopicSurfaceState,
  action: TopicSurfaceAction
): TopicSurfaceState {
  switch (action.type) {
    case 'start':
      return {
        ...state,
        mode: action.mode,
        blocked: false,
        loading: false
      }
    case 'run':
      return applyRun(state, action.run)
    case 'restore':
      return {
        ...state,
        batch: action.batch,
        refinement: action.refinement ?? action.batch?.basis.refinement ?? null,
        run: action.run,
        mode: action.mode ?? 'initial',
        blocked: false,
        loading: false,
        cacheSaved: action.cacheSaved ?? true
      }
    case 'refinement':
      return {
        ...state,
        refinement: action.refinement
      }
    case 'view':
      return { ...state, mode: action.mode, refinement: action.refinement }
    case 'blocked':
      return { ...state, blocked: true, loading: false }
  }
}

function currentKeys(batch: TopicBatch | null): string[] {
  return batch?.candidates.map((candidate) => candidate.key) ?? []
}

function refinementFields(
  refinement: TopicRefinement | null
): Pick<TopicGenerateRequest, 'scenarioId' | 'scenarioLabel' | 'request'> {
  if (refinement?.kind === 'scenario') return { scenarioId: refinement.scenarioId }
  if (refinement?.kind === 'customScenario') return { scenarioLabel: refinement.text }
  if (refinement?.kind === 'request') return { request: refinement.text }
  return {}
}

/**
 * `重新生成` and the first entry share one request shape: three topics, one
 * refinement at most, every visible key excluded so wording stays fresh.
 */
export function initialTopicRequest(
  profileId: string,
  refinement: TopicRefinement | null,
  batch: TopicBatch | null
): TopicGenerateRequest {
  return {
    profileId,
    count: 3,
    ...refinementFields(refinement),
    excludeCurrentKeys: currentKeys(batch),
    excludeTopicKeys: []
  }
}

/**
 * `换掉` keeps the visible row's scenario and focus. A custom scenario travels
 * as its label; only a row with no scenario at all falls back to the applied
 * free-text brief.
 */
export function rerollOneRequest(
  profileId: string,
  refinement: TopicRefinement | null,
  batch: TopicBatch | null,
  index: number
): TopicGenerateRequest {
  const candidate = batch?.candidates[index] ?? null
  const pin: Pick<
    TopicGenerateRequest,
    'scenarioId' | 'scenarioLabel' | 'request' | 'focusCategory'
  > = {}
  if (candidate?.scenarioId) pin.scenarioId = candidate.scenarioId
  else if (candidate?.scenarioLabel) pin.scenarioLabel = candidate.scenarioLabel
  else if (refinement?.kind === 'request') pin.request = refinement.text
  else if (refinement?.kind === 'scenario') pin.scenarioId = refinement.scenarioId
  if (candidate?.focusCategory) pin.focusCategory = candidate.focusCategory

  return {
    profileId,
    count: 1,
    replaceIndex: index,
    ...pin,
    excludeCurrentKeys: currentKeys(batch),
    excludeTopicKeys: []
  }
}

/** What `用这篇` hands to #26: the candidate plus the panel's default fields. */
export interface TopicHandoff {
  candidate: TopicCandidate
  prefill: NewDocumentPrefill
  /** The batch's createdAt; stored as the document topic's `generatedAt`. */
  generatedAt: string
  /** `继续写`: open this practice document instead of opening the panel. */
  existingDocumentId?: string
}

export function topicHandoff(
  candidate: TopicCandidate,
  generatedAt: string,
  existingDocumentId?: string
): TopicHandoff {
  return {
    candidate,
    prefill: {
      title: candidate.title,
      targetWords: candidate.targetWords,
      ...(candidate.scenarioId ? { scenarioId: candidate.scenarioId } : {}),
      topic: { candidate, generatedAt }
    },
    generatedAt,
    ...(existingDocumentId ? { existingDocumentId } : {})
  }
}

/**
 * `已开始 · N 词` rows read the same document list as the studio (#26).
 * Only practice documents with a topic block count; the newest wins because
 * the list is newest-first, and a free document can never own a topic key.
 */
export function startedTopicDocuments(
  documents: readonly DocumentSummary[]
): ReadonlyMap<string, DocumentSummary> {
  const started = new Map<string, DocumentSummary>()
  for (const document of documents) {
    const key = document.meta.kind === 'practice' ? (document.meta.topic?.key ?? null) : null
    if (key && !started.has(key)) started.set(key, document)
  }
  return started
}

/** A candidate as the stored topic block main writes on a practice document. */
export function candidateToTopicBlock(
  candidate: TopicCandidate,
  generatedAt: string
): TopicDocumentBlock {
  return {
    key: candidate.key,
    title: candidate.title,
    prompt: candidate.prompt,
    whyL1: candidate.whyL1,
    ...(candidate.scenarioLabel ? { scenarioLabel: candidate.scenarioLabel } : {}),
    ...(candidate.focusCategory ? { focusCategory: candidate.focusCategory } : {}),
    ...(candidate.starter ? { starter: candidate.starter } : {}),
    generatedAt
  }
}

/** A stored topic block back as a candidate, for the `用这篇` panel prefill. */
export function topicBlockToCandidate(
  topic: TopicDocumentBlock,
  targetWords: number,
  unit: TargetUnit
): TopicCandidate {
  return {
    key: topic.key,
    title: topic.title,
    prompt: topic.prompt,
    // An own topic's why-line is empty by design (ADR-0011); a candidate
    // requires one, so the prompt stands in — never an invalid candidate.
    whyL1: topic.whyL1.trim() ? topic.whyL1 : topic.prompt.slice(0, TOPIC_STARTER_MAX),
    ...(topic.scenarioLabel ? { scenarioLabel: topic.scenarioLabel } : {}),
    ...(topic.focusCategory ? { focusCategory: topic.focusCategory } : {}),
    // A candidate always carries a starter; an own topic has none, so the
    // block's own prompt stands in (the studio never shows this field).
    starter: topic.starter ?? {
      text: topic.prompt.slice(0, TOPIC_STARTER_MAX),
      glossL1: (topic.whyL1.trim() ? topic.whyL1 : topic.prompt).slice(0, TOPIC_STARTER_MAX)
    },
    targetWords,
    unit
  }
}

/**
 * Topics' `范文` action hands the studio a topic snapshot (ADR-0011). With a
 * practice document it opens that document on the Model text tab; without one
 * it opens the studio draft-less on the same tab — no document is created.
 */
export interface ModelTextHandoff {
  topic: TopicDocumentBlock
  targetWords: number
  generatedAt: string
  documentId?: string
}

export function modelTextHandoff(
  candidate: TopicCandidate,
  generatedAt: string,
  documentId?: string
): ModelTextHandoff {
  return {
    topic: candidateToTopicBlock(candidate, generatedAt),
    targetWords: candidate.targetWords,
    generatedAt,
    ...(documentId ? { documentId } : {})
  }
}

/** The row's chrome label; preset labels follow the UI language. */
export function candidateScenarioLabel(
  candidate: TopicCandidate,
  language: 'zh' | 'en'
): string | null {
  if (candidate.scenarioId) {
    return (
      SCENARIOS.find((scenario) => scenario.id === candidate.scenarioId)?.label[language] ?? null
    )
  }
  return candidate.scenarioLabel ?? null
}
