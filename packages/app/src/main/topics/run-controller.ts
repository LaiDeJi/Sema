import { randomUUID } from 'node:crypto'
import {
  type RunFailure,
  type RunTimeoutReason,
  type TopicBatch,
  type TopicGenerateRequest,
  type TopicRunState
} from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import { mapProviderFailure, type MappedFailure } from '../llm/failure'
import type { ObjectStreamInput } from '../llm/provider'
import {
  createRunTimers,
  defaultRunTimers,
  type RunTimerSet,
  type RunTimers
} from '../llm/run-timers'
import type { VerificationOutcome } from '../llm/verification'

/**
 * The main-process topic run engine (docs/design/topics.md,
 * docs/design/llm-call-states.md:214-222).
 *
 * One surface-scoped run per profile. It is status-only until it settles
 * exactly once into a batch, the 0-topic empty outcome, a cancel, or a failure.
 * A successful batch is handed to `onSettled` for durable storage; the
 * renderer owns the live status and decides when leaving 选题 cancels the run.
 */
export interface TopicRunSnapshot {
  profileId: string
  request: TopicGenerateRequest
  modelId: string
  /** The key read at run start; redacted from any logged provider text. */
  apiKey: string | null
  /** The credential id at run start; a mid-run Settings save is not retargeted. */
  connectionId: string
  /** URL host only, for the call log. */
  endpointHost: string
  /** Used only to split network copy into local and remote. */
  baseUrl: string
}

/** The stream signals the run engine hands to the provider. */
export type TopicGenerateInput = Pick<ObjectStreamInput, 'signal' | 'onBytes' | 'onFinishReason'>

export type TopicRunTimers = RunTimers

export interface TopicRunControllerDeps<Snapshot extends TopicRunSnapshot = TopicRunSnapshot> {
  /** Reads the profile, connection, key, journal read, and used keys at start. */
  loadSnapshot(request: TopicGenerateRequest): Promise<Snapshot>
  /** Builds the prompt, calls the provider, and finalizes the batch or null. */
  generate(snapshot: Snapshot, input: TopicGenerateInput): Promise<TopicBatch | null>
  /**
   * Applies the settled batch to the durable visible surface and reports
   * whether the write succeeded. Runs after the provider finishes and before
   * the run settles; cancel is held off while it is in progress.
   */
  onSettled(snapshot: Snapshot, batch: TopicBatch): Promise<boolean> | boolean
  log(record: LogRecord): Promise<void>
  applyVerification(outcome: VerificationOutcome, snapshot: Snapshot): Promise<void>
  onChanged(state: TopicRunState): void
  timers?: TopicRunTimers
  newRunId?: () => string
}

export interface TopicRunCancelRequest {
  profileId: string
  runId: string
}

export interface TopicRunController {
  /** Starts a run, or returns the live one for this profile unchanged. */
  start(request: TopicGenerateRequest): Promise<TopicRunState>
  cancel(input: TopicRunCancelRequest): Promise<TopicRunState>
  state(input: { profileId: string }): TopicRunState | null
  /** Resolves when the current run reaches a terminal state (or at once). */
  waitFor(input: { profileId: string }): Promise<TopicRunState | null>
  /** Drops a profile's run when its saved batch is invalidated by settings. */
  reset(input: { profileId: string }): void
}

interface ActiveRun<Snapshot extends TopicRunSnapshot> {
  state: TopicRunState
  abort: AbortController
  startedAt: number
  terminal: boolean
  /** Provider output is complete; the durable settle write is in progress. */
  settling: boolean
  resolveStarted: () => void
  started: Promise<void>
  waiters: Array<(state: TopicRunState) => void>
  snapshot: Snapshot | null
  clock: RunTimerSet | null
  /** The provider's terminal reason, safe to log; null when it sent none. */
  finishReason: string | null
}

function successRecord(
  snapshot: TopicRunSnapshot,
  elapsedMs: number,
  finishReason: string | null
): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'topics',
    failureKind: null,
    endpointHost: snapshot.endpointHost,
    model: snapshot.modelId,
    httpStatus: null,
    providerMessage: null,
    secrets: snapshot.apiKey ? [snapshot.apiKey] : [],
    elapsedMs,
    finishReason
  }
}

function failureRecord(
  snapshot: TopicRunSnapshot,
  elapsedMs: number,
  mapped: MappedFailure,
  finishReason: string | null
): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'topics',
    failureKind: mapped.failure.kind,
    endpointHost: snapshot.endpointHost,
    model: snapshot.modelId,
    httpStatus: mapped.httpStatus,
    providerMessage: mapped.providerMessage,
    secrets: snapshot.apiKey ? [snapshot.apiKey] : [],
    elapsedMs,
    finishReason
  }
}

export function createTopicRunController<Snapshot extends TopicRunSnapshot = TopicRunSnapshot>(
  deps: TopicRunControllerDeps<Snapshot>
): TopicRunController {
  const timers = deps.timers ?? defaultRunTimers
  const newRunId = deps.newRunId ?? (() => randomUUID())
  const runs = new Map<string, ActiveRun<Snapshot>>()

  function elapsed(run: ActiveRun<Snapshot>): number {
    return Math.max(0, Math.round(timers.now() - run.startedAt))
  }

  function publish(
    run: ActiveRun<Snapshot>,
    patch: Partial<TopicRunState>,
    finalElapsed?: number
  ): TopicRunState {
    const next: TopicRunState = {
      ...run.state,
      ...patch,
      elapsedMs: finalElapsed ?? elapsed(run)
    }
    run.state = next
    deps.onChanged(next)
    return next
  }

  function timerSet(run: ActiveRun<Snapshot>): RunTimerSet {
    if (!run.clock) {
      run.clock = createRunTimers(timers, {
        onSlow: () => publish(run, { slow: true }),
        onTimeout: (reason) => timeout(run, reason),
        inactive: () => run.terminal
      })
    }
    return run.clock
  }

  function finish(
    run: ActiveRun<Snapshot>,
    patch: Partial<TopicRunState>,
    finalElapsed?: number
  ): TopicRunState {
    run.terminal = true
    run.settling = false
    run.clock?.stop()
    const state = publish(run, { settling: false, ...patch }, finalElapsed)
    run.resolveStarted()
    for (const waiter of run.waiters.splice(0)) waiter(state)
    return state
  }

  function reportFailure(run: ActiveRun<Snapshot>, error: unknown): void {
    const snapshot = run.snapshot
    const mapped = snapshot
      ? mapProviderFailure(error, snapshot.baseUrl)
      : { failure: { kind: 'invalid' } as RunFailure, httpStatus: null, providerMessage: null }
    const elapsedMs = elapsed(run)
    finish(run, {
      status: 'failed',
      failure: mapped.failure,
      batch: null,
      slow: run.state.slow
    })

    if (!snapshot) return
    void deps.log(failureRecord(snapshot, elapsedMs, mapped, run.finishReason)).catch(() => {})
    if (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model') {
      void deps.applyVerification(mapped.failure.kind, snapshot).catch(() => {})
    }
  }

  function timeout(run: ActiveRun<Snapshot>, reason: RunTimeoutReason): void {
    if (run.terminal) return
    run.abort.abort()
    if (!run.snapshot) return
    const mapped: MappedFailure = {
      failure: { kind: 'timeout', timeoutReason: reason },
      httpStatus: null,
      providerMessage: `run timed out (${reason})`
    }
    const elapsedMs = elapsed(run)
    finish(run, { status: 'failed', failure: mapped.failure, batch: null })
    void deps.log(failureRecord(run.snapshot, elapsedMs, mapped, run.finishReason)).catch(() => {})
  }

  async function execute(run: ActiveRun<Snapshot>, request: TopicGenerateRequest): Promise<void> {
    let snapshot: Snapshot
    try {
      snapshot = await deps.loadSnapshot(request)
    } catch (error) {
      reportFailure(run, error)
      return
    }
    run.snapshot = snapshot
    if (run.terminal) return

    const clock = timerSet(run)
    clock.start()

    let generation: Promise<TopicBatch | null>
    try {
      generation = deps.generate(snapshot, {
        signal: run.abort.signal,
        onBytes: () => clock.bytes(),
        onFinishReason: (reason) => {
          run.finishReason = reason
        }
      })
    } catch (error) {
      if (!run.terminal) reportFailure(run, error)
      return
    }
    run.resolveStarted()

    let batch: TopicBatch | null
    try {
      batch = await generation
    } catch (error) {
      if (!run.terminal) reportFailure(run, error)
      return
    }
    if (run.terminal) return
    // The response is complete: no timeout can apply to the finalize step.
    clock.stop()

    const elapsedMs = elapsed(run)
    let cacheSaved = true
    if (batch) {
      run.settling = true
      publish(run, { settling: true })
      try {
        cacheSaved = await deps.onSettled(snapshot, batch)
      } catch (error) {
        console.warn('[sema] topic batch was not saved', error)
        cacheSaved = false
      }
      if (run.terminal) return
    }
    finish(
      run,
      {
        status: batch ? 'settled' : 'settled-empty',
        failure: null,
        batch,
        cacheSaved
      },
      elapsedMs
    )
    void deps.applyVerification('success', snapshot).catch(() => {})
    void deps.log(successRecord(snapshot, elapsedMs, run.finishReason)).catch(() => {})
  }

  return {
    async start(request) {
      const key = request.profileId
      const existing = runs.get(key)
      if (existing && !existing.terminal) return existing.state

      const startedAt = timers.now()
      let resolveStarted!: () => void
      const started = new Promise<void>((resolve) => {
        resolveStarted = resolve
      })
      const run: ActiveRun<Snapshot> = {
        state: {
          runId: newRunId(),
          profileId: request.profileId,
          status: 'running',
          elapsedMs: 0,
          slow: false,
          failure: null,
          batch: null
        },
        abort: new AbortController(),
        startedAt,
        terminal: false,
        settling: false,
        resolveStarted,
        started,
        waiters: [],
        snapshot: null,
        clock: null,
        finishReason: null
      }
      runs.set(key, run)
      deps.onChanged(run.state)
      void execute(run, request)
      await run.started
      return run.state
    },

    cancel(input) {
      const run = runs.get(input.profileId)
      if (!run) return Promise.reject(new Error('run-not-found'))
      if (run.terminal) return Promise.resolve(run.state)
      if (run.state.runId !== input.runId) return Promise.resolve(run.state)
      // The provider already answered; the durable settle is in flight. A
      // cancel here would either lose the new batch or save a cancelled one.
      if (run.settling) return Promise.resolve(run.state)

      run.abort.abort()
      const elapsedMs = elapsed(run)
      finish(run, { status: 'cancelled', failure: null, batch: null })
      if (run.snapshot) {
        void deps.log(successRecord(run.snapshot, elapsedMs, run.finishReason)).catch(() => {})
      }
      return Promise.resolve(run.state)
    },

    state(input) {
      return runs.get(input.profileId)?.state ?? null
    },

    waitFor(input) {
      const run = runs.get(input.profileId)
      if (!run) return Promise.resolve(null)
      if (run.terminal) return Promise.resolve(run.state)
      return new Promise((resolve) => {
        run.waiters.push(resolve)
      })
    },

    reset(input) {
      const run = runs.get(input.profileId)
      if (!run) return
      if (!run.terminal) {
        run.abort.abort()
        // Publish the terminal cancel so every observer (activity registry,
        // renderer notice tracker, waiters) sees the same single settle.
        finish(run, { status: 'cancelled', failure: null, batch: null })
      }
      runs.delete(input.profileId)
    }
  }
}
