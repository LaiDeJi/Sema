import { randomUUID } from 'node:crypto'
import {
  DiscussionOutputSchema,
  type DiscussionOutput,
  type DiscussionState,
  type RunFailure,
  type RunTimeoutReason
} from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import { mapProviderFailure } from '../llm/failure'
import {
  createRunTimers,
  defaultRunTimers,
  type RunTimerSet,
  type RunTimers
} from '../llm/run-timers'
import type { VerificationOutcome } from '../llm/verification'
import type { DiscussionProvider } from './provider'

export type { DiscussionProvider } from './provider'

/**
 * One saved follow-up conversation about one reviewed issue
 * (docs/design/feedback-studio.md, docs/design/llm-call-states.md).
 *
 * The question is already on the immutable version before the request leaves
 * main. A retry reuses the latest unanswered user message and never appends it
 * again. The run is status-only, cancellable, settles once, and only writes the
 * assistant answer after a complete, valid response.
 */
export interface DiscussionSnapshot {
  profileId: string
  documentId: string
  documentVersionId: string
  issueId: string
  /** The latest unanswered learner question; the thread itself lives in main. */
  question: string
  modelId: string
  effort?: string
  apiKey: string | null
  connectionId: string
  endpointHost: string
  baseUrl: string
  prompt: { system: string; prompt: string }
  provider: DiscussionProvider
}

export interface DiscussionIdentity {
  profileId: string
  documentId: string
  documentVersionId: string
  issueId: string
}

export interface DiscussionStartInput extends DiscussionIdentity {
  /** A new question, or null to retry the latest unanswered one. */
  question: string | null
}

export interface DiscussionCancelRequest extends DiscussionIdentity {
  runId: string
}

export interface DiscussionControllerDeps {
  /** Validates ids, appends a new question when one was sent, and builds the prompt. */
  loadSnapshot(input: DiscussionStartInput): Promise<DiscussionSnapshot>
  /** Appends the assistant answer to the same version + issue thread. */
  appendAnswer(snapshot: DiscussionSnapshot, answerL1: string): Promise<void>
  log(record: LogRecord): Promise<void>
  /** Success stamps; auth and model clear; other outcomes do nothing. */
  applyVerification(outcome: VerificationOutcome, snapshot: DiscussionSnapshot): Promise<void>
  onChanged(state: DiscussionState): void
  timers?: RunTimers
  newRunId?: () => string
}

export interface DiscussionController {
  start(input: DiscussionStartInput): Promise<DiscussionState>
  cancel(input: DiscussionCancelRequest): Promise<DiscussionState>
  state(input: DiscussionIdentity): DiscussionState | null
  /** Resolves when the current run reaches a terminal state (or at once). */
  waitFor(input: DiscussionIdentity): Promise<DiscussionState | null>
}

interface ActiveRun {
  key: string
  state: DiscussionState
  abort: AbortController
  startedAt: number
  terminal: boolean
  commitStarted: boolean
  resolveStarted: () => void
  waiters: Array<(state: DiscussionState) => void>
  snapshot: DiscussionSnapshot | null
  clock: RunTimerSet | null
}

function runKey(input: DiscussionIdentity): string {
  return [input.profileId, input.documentId, input.documentVersionId, input.issueId].join('\u0000')
}

function callRecord(
  snapshot: DiscussionSnapshot,
  elapsedMs: number,
  failure: RunFailure | null,
  providerMessage: string | null,
  httpStatus: number | null
): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'discussion',
    failureKind: failure?.kind ?? null,
    endpointHost: snapshot.endpointHost,
    model: snapshot.modelId,
    httpStatus,
    providerMessage,
    secrets: snapshot.apiKey ? [snapshot.apiKey] : [],
    elapsedMs
  }
}

export function createDiscussionController(deps: DiscussionControllerDeps): DiscussionController {
  const timers = deps.timers ?? defaultRunTimers
  const newRunId = deps.newRunId ?? (() => randomUUID())
  const runs = new Map<string, ActiveRun>()

  function elapsed(run: ActiveRun): number {
    return Math.max(0, Math.round(timers.now() - run.startedAt))
  }

  function publish(run: ActiveRun, patch: Partial<DiscussionState>): DiscussionState {
    const next: DiscussionState = { ...run.state, ...patch, elapsedMs: elapsed(run) }
    run.state = next
    deps.onChanged(next)
    return next
  }

  function timerSet(run: ActiveRun): RunTimerSet {
    if (!run.clock) {
      run.clock = createRunTimers(timers, {
        onSlow: () => publish(run, { slow: true }),
        onTimeout: (reason) => timeout(run, reason),
        inactive: () => run.terminal || run.commitStarted
      })
    }
    return run.clock
  }

  function finish(run: ActiveRun, patch: Partial<DiscussionState>): DiscussionState {
    run.terminal = true
    run.clock?.stop()
    const state = publish(run, patch)
    run.resolveStarted()
    for (const waiter of run.waiters.splice(0)) waiter(state)
    return state
  }

  function reportFailure(run: ActiveRun, error: unknown): void {
    const snapshot = run.snapshot
    const mapped = snapshot
      ? mapProviderFailure(error, snapshot.baseUrl)
      : { failure: { kind: 'invalid' } as RunFailure, httpStatus: null, providerMessage: null }
    const elapsedMs = elapsed(run)
    finish(run, {
      status: 'failed',
      failure: mapped.failure,
      slow: run.state.slow
    })
    if (!snapshot) return
    void deps
      .log(
        callRecord(snapshot, elapsedMs, mapped.failure, mapped.providerMessage, mapped.httpStatus)
      )
      .catch(() => {})
    if (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model') {
      void deps.applyVerification(mapped.failure.kind, snapshot).catch(() => {})
    }
  }

  function timeout(run: ActiveRun, reason: RunTimeoutReason): void {
    if (run.terminal || run.commitStarted) return
    run.abort.abort()
    if (!run.snapshot) return
    const failure: RunFailure = { kind: 'timeout', timeoutReason: reason }
    const elapsedMs = elapsed(run)
    finish(run, { status: 'failed', failure })
    void deps
      .log(callRecord(run.snapshot, elapsedMs, failure, `run timed out (${reason})`, null))
      .catch(() => {})
  }

  async function execute(run: ActiveRun, input: DiscussionStartInput): Promise<void> {
    let snapshot: DiscussionSnapshot
    try {
      snapshot = await deps.loadSnapshot(input)
    } catch (error) {
      reportFailure(run, error)
      return
    }
    run.snapshot = snapshot
    if (run.terminal) return

    const clock = timerSet(run)
    clock.start()

    run.resolveStarted()
    let output: DiscussionOutput
    try {
      output = DiscussionOutputSchema.parse(
        await snapshot.provider.stream({
          system: snapshot.prompt.system,
          prompt: snapshot.prompt.prompt,
          signal: run.abort.signal,
          onBytes: () => clock.bytes()
        })
      )
    } catch (error) {
      if (!run.terminal) reportFailure(run, error)
      return
    }
    if (run.terminal) return
    clock.stop()

    run.commitStarted = true
    const elapsedMs = elapsed(run)
    try {
      await deps.appendAnswer(snapshot, output.answerL1)
    } catch (error) {
      run.commitStarted = false
      reportFailure(run, error)
      return
    }
    if (run.terminal) return
    run.commitStarted = false

    finish(run, { status: 'settled', failure: null })
    void deps.applyVerification('success', snapshot).catch(() => {})
    void deps.log(callRecord(snapshot, elapsedMs, null, null, null)).catch(() => {})
  }

  return {
    async start(input) {
      const key = runKey(input)
      const existing = runs.get(key)
      if (existing && !existing.terminal) return existing.state

      const startedAt = timers.now()
      let resolveStarted!: () => void
      const started = new Promise<void>((resolve) => {
        resolveStarted = resolve
      })
      const run: ActiveRun = {
        key,
        state: {
          runId: newRunId(),
          profileId: input.profileId,
          documentId: input.documentId,
          documentVersionId: input.documentVersionId,
          issueId: input.issueId,
          status: 'running',
          elapsedMs: 0,
          slow: false,
          failure: null
        },
        abort: new AbortController(),
        startedAt,
        terminal: false,
        commitStarted: false,
        resolveStarted,
        waiters: [],
        snapshot: null,
        clock: null
      }
      runs.set(key, run)
      deps.onChanged(run.state)
      void execute(run, input)
      await started
      return run.state
    },

    cancel(input) {
      const run = runs.get(runKey(input))
      if (!run) return Promise.reject(new Error('run-not-found'))
      if (run.terminal || run.commitStarted) return Promise.resolve(run.state)
      if (run.state.runId !== input.runId) return Promise.resolve(run.state)

      run.abort.abort()
      const elapsedMs = elapsed(run)
      finish(run, { status: 'cancelled', failure: null })
      if (run.snapshot) {
        void deps.log(callRecord(run.snapshot, elapsedMs, null, null, null)).catch(() => {})
      }
      return Promise.resolve(run.state)
    },

    state(input) {
      return runs.get(runKey(input))?.state ?? null
    },

    waitFor(input) {
      const run = runs.get(runKey(input))
      if (!run) return Promise.resolve(null)
      if (run.terminal) return Promise.resolve(run.state)
      return new Promise((resolve) => {
        run.waiters.push(resolve)
      })
    }
  }
}
