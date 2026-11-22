import {
  SCENARIOS,
  type DocumentSummary,
  type TopicBatch,
  type TopicCandidate,
  type TopicGenerateRequest,
  type TopicRefinement,
  type TopicRunState
} from '@sema/shared'
import type { NewDocumentPrefill } from '../components/studio/new-document-panel'

/**
 * The topics surface's session state (docs/design/topics.md:57-71).
 *
 * A batch is renderer session state: entering starts one only when the session
 * holds none, and leaving keeps the last settled batch for the return.
 * Reroll-all keeps the old batch until the new one settles and leaves it as a
 * one-step undo; reroll-one swaps a single row and is never versioned.
 */
export type TopicRunMode = 'initial' | 'reroll-one' | 'reroll-all'

/**
 * The last settled batch lives outside the mounted page for the app session:
 * `用这篇` navigates to writing and unmounts 选题, and returning must still show
 * the batch so its started rows (已开始 · N 词 / 继续写) are reachable. It is
 * renderer-only and never persisted, so a restart starts fresh.
 */
export interface TopicBatchSession {
  batch: TopicBatch | null
  previousBatch: TopicBatch | null
  refinement: TopicRefinement | null
}

let sessionCache: ({ profileId: string } & TopicBatchSession) | null = null

export function readTopicBatchSession(profileId: string): TopicBatchSession | null {
  if (sessionCache?.profileId !== profileId) return null
  const { batch, previousBatch, refinement } = sessionCache
  return { batch, previousBatch, refinement }
}

export function saveTopicBatchSession(profileId: string, session: TopicBatchSession): void {
  sessionCache = { profileId, ...session }
}

/** A profile switch starts the next 选题 visit with no earlier batch. */
export function clearTopicBatchSession(): void {
  sessionCache = null
}

/** The surface state a mount starts from: a cached batch, or a fresh entry. */
export function topicSurfaceForProfile(profileId: string): TopicSurfaceState {
  const session = readTopicBatchSession(profileId)
  return session ? { ...initialTopicSurfaceState, ...session } : initialTopicSurfaceState
}

/** Entering 选题 starts a batch only when the session has none to show. */
export function needsInitialTopicBatch(state: Pick<TopicSurfaceState, 'batch'>): boolean {
  return state.batch === null
}

export interface TopicSurfaceState {
  batch: TopicBatch | null
  /** One-step `上一批`; cleared by a refinement change and after an undo. */
  previousBatch: TopicBatch | null
  refinement: TopicRefinement | null
  run: TopicRunState | null
  mode: TopicRunMode
  /** The row being replaced by 换掉, in the current batch's order. */
  rerollIndex: number | null
  /** A start rejected before a run (missing connection): blocked, not failed. */
  blocked: boolean
}

export const initialTopicSurfaceState: TopicSurfaceState = {
  batch: null,
  previousBatch: null,
  refinement: null,
  run: null,
  mode: 'initial',
  rerollIndex: null,
  blocked: false
}

export type TopicSurfaceAction =
  | { type: 'start'; mode: TopicRunMode; index?: number | null }
  | { type: 'run'; run: TopicRunState }
  | { type: 'refinement'; refinement: TopicRefinement | null }
  | { type: 'undo' }
  | { type: 'blocked' }

function sameRefinement(left: TopicRefinement | null, right: TopicRefinement | null): boolean {
  if (left === right) return true
  if (left === null || right === null) return false
  if (left.kind !== right.kind) return false
  if (left.kind === 'scenario' && right.kind === 'scenario') {
    return left.scenarioId === right.scenarioId
  }
  return 'text' in left && 'text' in right && left.text === right.text
}

function replaceRow(batch: TopicBatch, index: number, candidate: TopicCandidate): TopicBatch {
  if (index < 0 || index >= batch.candidates.length) return batch
  return {
    ...batch,
    candidates: batch.candidates.map((entry, position) => (position === index ? candidate : entry))
  }
}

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
    return { ...state, run, blocked: false }
  }

  if (run.status === 'settled' && run.batch) {
    if (state.mode === 'reroll-one') {
      const replacement = run.batch.candidates[0]
      return {
        ...state,
        run,
        blocked: false,
        batch:
          state.batch && state.rerollIndex !== null && replacement
            ? replaceRow(state.batch, state.rerollIndex, replacement)
            : state.batch,
        mode: 'initial',
        rerollIndex: null
      }
    }
    return {
      ...state,
      run,
      blocked: false,
      batch: run.batch,
      // Undo only spans batches that answer the same brief; a changed
      // refinement makes the old batch answer a different one.
      previousBatch:
        state.mode === 'reroll-all' &&
        state.batch !== null &&
        sameRefinement(state.batch.basis.refinement, run.batch.basis.refinement)
          ? state.batch
          : null,
      mode: 'initial',
      rerollIndex: null
    }
  }

  // settled-empty keeps the current batch usable; failed and cancelled never
  // destroy it. The status line carries the outcome.
  return { ...state, run, blocked: false, mode: 'initial', rerollIndex: null }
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
        rerollIndex: action.index ?? null,
        blocked: false
      }
    case 'run':
      return applyRun(state, action.run)
    case 'refinement':
      return {
        ...state,
        refinement: action.refinement,
        previousBatch: sameRefinement(state.refinement, action.refinement)
          ? state.previousBatch
          : null
      }
    case 'undo':
      if (!state.previousBatch) return state
      return { ...state, batch: state.previousBatch, previousBatch: null }
    case 'blocked':
      return { ...state, blocked: true }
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
 * `换一批` and the first entry share one request shape: three topics, one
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
