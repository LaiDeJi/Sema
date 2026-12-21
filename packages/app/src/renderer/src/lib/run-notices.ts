import { isRunTerminalStatus } from '@sema/shared'
import type { SurfaceId } from './shell'

/**
 * Renderer-side completion notices for model runs (docs/design/app-shell.md).
 *
 * The app-level coordinator is the one listener for every run channel. It keys
 * each run by profile + run id, so a profile switch cannot make a settle look
 * like a run of the newly active profile. A notice is emitted only when a run
 * settles while its owning surface is NOT in the foreground; an explicit
 * cancellation is silent. This module holds the pure decision logic; the React
 * coordinator is a thin subscriber around it.
 */
export type RunKind =
  | 'feedback'
  | 'improvement'
  | 'discussion'
  | 'second-opinion'
  | 'topics'
  | 'drill-generation'
  | 'drill-judge'
  | 'model-text'

export interface RunIdentity {
  profileId: string
  runId: string
}

export interface RunObservation extends RunIdentity {
  kind: RunKind
  status: string
  /** Only the renderer-safe failure envelope; raw provider text stays in main. */
  failure?: { kind: string } | null
  /** A topic batch whose atomic cache write failed is session-only. */
  sessionOnly?: boolean
}

export interface Foreground {
  surface: SurfaceId
  profileId: string
}

export interface RunNotice extends RunIdentity {
  /** Same key the coordinator and the toast use; one notice per run per settle. */
  id: string
  kind: RunKind
  surface: SurfaceId
  outcome: 'success' | 'failure'
  sessionOnly?: boolean
}

const LIVE = new Set(['idle', 'running'])
const CANCELLED = new Set(['cancelled'])

/** One owner per run kind; the surface a `View …` action returns to. */
const OWNER_SURFACE: Record<RunKind, SurfaceId> = {
  feedback: 'writing',
  improvement: 'writing',
  discussion: 'writing',
  'second-opinion': 'journal',
  topics: 'topics',
  'drill-generation': 'drills',
  'drill-judge': 'drills',
  'model-text': 'writing'
}

export function runKey(identity: RunIdentity): string {
  return `${identity.profileId}\u0000${identity.runId}`
}

export function ownerSurface(kind: RunKind): SurfaceId {
  return OWNER_SURFACE[kind]
}

export function isRunCancellation(status: string): boolean {
  return CANCELLED.has(status)
}

export function isRunTerminal(status: string): boolean {
  return isRunTerminalStatus(status) && !isRunCancellation(status)
}

export function isRunLive(status: string): boolean {
  return LIVE.has(status)
}

export interface RunNoticeTracker {
  /** Returns a notice only for an off-surface, non-cancelled settle. */
  observe(observation: RunObservation, foreground: Foreground): RunNotice | null
  /**
   * The same observation plus whether this was a fresh settle: the run was seen
   * live in this app session before its terminal event. Rehydration is not
   * fresh. Clean-check uses this without duplicating the was-live rule.
   */
  observeOutcome(observation: RunObservation, foreground: Foreground): RunObservationOutcome
  /** Called when the user dismisses a notice, making room for a later run. */
  forget(key: string): void
  reset(): void
}

export interface RunObservationOutcome {
  notice: RunNotice | null
  freshSettle: boolean
}

export function createRunNoticeTracker(): RunNoticeTracker {
  /** The runs seen live in this app session; a notice needs a prior live run. */
  const live = new Set<string>()
  /** Emitted notices, so a repeated broadcast cannot stack two toasts. */
  const emitted = new Set<string>()

  function observeOutcome(
    observation: RunObservation,
    foreground: Foreground
  ): RunObservationOutcome {
    const key = runKey(observation)
    if (isRunLive(observation.status)) {
      live.add(key)
      emitted.delete(key)
      return { notice: null, freshSettle: false }
    }
    if (isRunCancellation(observation.status)) {
      live.delete(key)
      emitted.delete(key)
      return { notice: null, freshSettle: false }
    }
    if (!isRunTerminal(observation.status)) return { notice: null, freshSettle: false }
    const wasLive = live.has(key)
    live.delete(key)
    // A terminal event without a preceding live event is a rehydration read,
    // not a fresh settle. It must not produce a notification.
    if (!wasLive || emitted.has(key)) return { notice: null, freshSettle: false }
    const surface = ownerSurface(observation.kind)
    if (foreground.profileId === observation.profileId && foreground.surface === surface) {
      return { notice: null, freshSettle: true }
    }
    emitted.add(key)
    return {
      freshSettle: true,
      notice: {
        id: key,
        runId: observation.runId,
        kind: observation.kind,
        profileId: observation.profileId,
        surface,
        outcome: observation.failure?.kind ? 'failure' : 'success',
        ...(observation.sessionOnly ? { sessionOnly: true } : {})
      }
    }
  }

  return {
    observe(observation, foreground) {
      return observeOutcome(observation, foreground).notice
    },

    observeOutcome,

    forget(key) {
      emitted.delete(key)
    },

    reset() {
      live.clear()
      emitted.clear()
    }
  }
}

/** One copy table per run kind: a new kind needs one entry here and two locale rows. */
export const RUN_NOTICE_COPY: Record<
  RunKind,
  { title: string; success: string; failure: string; action: string }
> = {
  feedback: {
    title: 'runNotice.feedbackTitle',
    success: 'runNotice.feedbackDone',
    failure: 'runNotice.feedbackFailed',
    action: 'runNotice.viewWriting'
  },
  improvement: {
    title: 'runNotice.improvementTitle',
    success: 'runNotice.improvementDone',
    failure: 'runNotice.improvementFailed',
    action: 'runNotice.viewWriting'
  },
  discussion: {
    title: 'runNotice.discussionTitle',
    success: 'runNotice.discussionDone',
    failure: 'runNotice.discussionFailed',
    action: 'runNotice.viewWriting'
  },
  'second-opinion': {
    title: 'runNotice.secondOpinionTitle',
    success: 'runNotice.secondOpinionDone',
    failure: 'runNotice.secondOpinionFailed',
    action: 'runNotice.viewJournal'
  },
  topics: {
    title: 'runNotice.topicsTitle',
    success: 'runNotice.topicsDone',
    failure: 'runNotice.topicsFailed',
    action: 'runNotice.viewTopics'
  },
  'drill-generation': {
    title: 'runNotice.drillGenerationTitle',
    success: 'runNotice.drillGenerationDone',
    failure: 'runNotice.drillGenerationFailed',
    action: 'runNotice.viewDrills'
  },
  'drill-judge': {
    title: 'runNotice.drillJudgeTitle',
    success: 'runNotice.drillJudgeDone',
    failure: 'runNotice.drillJudgeFailed',
    action: 'runNotice.viewDrills'
  },
  'model-text': {
    title: 'runNotice.modelTextTitle',
    success: 'runNotice.modelTextDone',
    failure: 'runNotice.modelTextFailed',
    action: 'runNotice.viewWriting'
  }
}

export const RUN_NOTICE_TITLE_KEYS: Record<RunKind, string> = Object.fromEntries(
  Object.entries(RUN_NOTICE_COPY).map(([kind, copy]) => [kind, copy.title])
) as Record<RunKind, string>

export const RUN_NOTICE_BODY_KEYS: Record<
  RunKind,
  Record<'success' | 'failure', string>
> = Object.fromEntries(
  Object.entries(RUN_NOTICE_COPY).map(([kind, copy]) => [
    kind,
    { success: copy.success, failure: copy.failure }
  ])
) as Record<RunKind, Record<'success' | 'failure', string>>

export const RUN_NOTICE_ACTION_KEYS: Record<RunKind, string> = Object.fromEntries(
  Object.entries(RUN_NOTICE_COPY).map(([kind, copy]) => [kind, copy.action])
) as Record<RunKind, string>
