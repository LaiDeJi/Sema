import {
  SCENARIOS,
  sameTopicRefinement,
  type DocumentSummary,
  type TopicBatch,
  type TopicCandidate,
  type TopicGenerateRequest,
  type TopicRefinement,
  type TopicRunState
} from '@sema/shared'
import type { NewDocumentPrefill } from '../components/studio/new-document-panel'

/**
 * The topics surface's visible state (docs/design/topics.md:14-46).
 *
 * Main owns the durable latest batch, the session-only `上一批` target, and
 * every visible row transition. The renderer hydrates both on mount, shows
 * Generate when neither exists, and sends only ids, options, the replacement
 * row, and current keys.
 */
export type TopicRunMode = 'initial' | 'reroll-one' | 'reroll-all'

export interface TopicSurfaceState {
  batch: TopicBatch | null
  /** One-step `上一批`; cleared by a refinement change and after an undo. */
  previousBatch: TopicBatch | null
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
  previousBatch: null,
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
      previousBatch?: TopicBatch | null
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
  // post-settle surface, including row merges, undo versioning, and failures.
  if (run.surface) {
    const batch = run.surface.batch
    return {
      ...state,
      run,
      blocked: false,
      loading: false,
      batch,
      previousBatch: run.surface.previousBatch,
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
        previousBatch: action.previousBatch ?? null,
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
        refinement: action.refinement,
        previousBatch: sameTopicRefinement(state.refinement, action.refinement)
          ? state.previousBatch
          : null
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
