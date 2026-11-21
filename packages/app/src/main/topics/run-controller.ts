import { randomUUID } from 'node:crypto'
import {
  RUN_HARD_CAP_MS,
  RUN_SLOW_MS,
  RUN_ZERO_BYTES_MS,
  type RunFailure,
  type TopicBatch,
  type TopicGenerateRequest,
  type TopicRunState
} from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import { mapProviderFailure, type MappedFailure } from '../llm/failure'
import type { VerificationOutcome } from '../llm/verification'

/**
 * The main-process topic run engine (docs/design/topics.md,
 * docs/design/llm-call-states.md:214-222).
 *
 * One surface-scoped run per profile. It is status-only until it settles
 * exactly once into a batch, the 0-topic empty outcome, a cancel, or a failure.
 * Nothing is written to disk. The renderer owns the visible batch and decides
 * when leaving 选题 cancels the live run.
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

export interface TopicGenerateInput {
  signal: AbortSignal
  /** Bytes arrived; resets the 45 s zero-bytes timeout. */
  onBytes: () => void
}

export interface TopicRunTimers {
  now(): number
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface TopicRunControllerDeps<Snapshot extends TopicRunSnapshot = TopicRunSnapshot> {
  /** Reads the profile, connection, key, journal read, and used keys at start. */
  loadSnapshot(request: TopicGenerateRequest): Promise<Snapshot>
  /** Builds the prompt, calls the provider, and finalizes the batch or null. */
  generate(snapshot: Snapshot, input: TopicGenerateInput): Promise<TopicBatch | null>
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
}

interface ActiveRun<Snapshot extends TopicRunSnapshot> {
  state: TopicRunState
  abort: AbortController
  handles: Set<unknown>
  startedAt: number
  terminal: boolean
  slowReported: boolean
  resolveStarted: () => void
  started: Promise<void>
  waiters: Array<(state: TopicRunState) => void>
  snapshot: Snapshot | null
  zeroTimer: unknown
}

const defaultTimers: TopicRunTimers = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
}

function successRecord(snapshot: TopicRunSnapshot, elapsedMs: number): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'topics',
    failureKind: null,
    endpointHost: snapshot.endpointHost,
    model: snapshot.modelId,
    httpStatus: null,
    providerMessage: null,
    secrets: snapshot.apiKey ? [snapshot.apiKey] : [],
    elapsedMs
  }
}

function failureRecord(
  snapshot: TopicRunSnapshot,
  elapsedMs: number,
  mapped: MappedFailure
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
    elapsedMs
  }
}

export function createTopicRunController<Snapshot extends TopicRunSnapshot = TopicRunSnapshot>(
  deps: TopicRunControllerDeps<Snapshot>
): TopicRunController {
  const timers = deps.timers ?? defaultTimers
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

  function clearTimers(run: ActiveRun<Snapshot>): void {
    for (const handle of run.handles) timers.clearTimeout(handle)
    run.handles.clear()
    if (run.zeroTimer !== undefined) {
      timers.clearTimeout(run.zeroTimer)
      run.zeroTimer = undefined
    }
  }

  function arm(run: ActiveRun<Snapshot>, ms: number, callback: () => void): void {
    const handle = timers.setTimeout(() => {
      run.handles.delete(handle)
      callback()
    }, ms)
    run.handles.add(handle)
  }

  function finish(
    run: ActiveRun<Snapshot>,
    patch: Partial<TopicRunState>,
    finalElapsed?: number
  ): TopicRunState {
    run.terminal = true
    clearTimers(run)
    const state = publish(run, patch, finalElapsed)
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
    void deps.log(failureRecord(snapshot, elapsedMs, mapped)).catch(() => {})
    if (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model') {
      void deps.applyVerification(mapped.failure.kind, snapshot).catch(() => {})
    }
  }

  function timeout(run: ActiveRun<Snapshot>): void {
    if (run.terminal) return
    run.abort.abort()
    if (!run.snapshot) return
    const mapped: MappedFailure = {
      failure: { kind: 'timeout' },
      httpStatus: null,
      providerMessage: 'run timed out'
    }
    const elapsedMs = elapsed(run)
    finish(run, { status: 'failed', failure: mapped.failure, batch: null })
    void deps.log(failureRecord(run.snapshot, elapsedMs, mapped)).catch(() => {})
  }

  function armZeroBytesTimer(run: ActiveRun<Snapshot>): void {
    if (run.terminal) return
    if (run.zeroTimer !== undefined) timers.clearTimeout(run.zeroTimer)
    run.zeroTimer = timers.setTimeout(() => {
      run.zeroTimer = undefined
      timeout(run)
    }, RUN_ZERO_BYTES_MS)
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

    arm(run, RUN_SLOW_MS, () => {
      if (run.terminal || run.slowReported) return
      run.slowReported = true
      publish(run, { slow: true })
    })
    armZeroBytesTimer(run)
    arm(run, RUN_HARD_CAP_MS, () => timeout(run))

    let generation: Promise<TopicBatch | null>
    try {
      generation = deps.generate(snapshot, {
        signal: run.abort.signal,
        onBytes: () => armZeroBytesTimer(run)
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
    clearTimers(run)

    const elapsedMs = elapsed(run)
    finish(
      run,
      {
        status: batch ? 'settled' : 'settled-empty',
        failure: null,
        batch
      },
      elapsedMs
    )
    void deps.applyVerification('success', snapshot).catch(() => {})
    void deps.log(successRecord(snapshot, elapsedMs)).catch(() => {})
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
        handles: new Set(),
        startedAt,
        terminal: false,
        slowReported: false,
        resolveStarted,
        started,
        waiters: [],
        snapshot: null,
        zeroTimer: undefined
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

      run.abort.abort()
      const elapsedMs = elapsed(run)
      finish(run, { status: 'cancelled', failure: null, batch: null })
      if (run.snapshot) {
        void deps.log(successRecord(run.snapshot, elapsedMs)).catch(() => {})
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
    }
  }
}
