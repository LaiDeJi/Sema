import { randomUUID } from 'node:crypto'
import {
  RUN_HARD_CAP_MS,
  RUN_SLOW_MS,
  RUN_ZERO_BYTES_MS,
  SecondOpinionOutputSchema,
  secondOpinionVerdict,
  type RunFailure,
  type SecondOpinionOutput,
  type SecondOpinionState
} from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import { mapRunFailure, type RunTimers } from '../feedback/run-controller'

/**
 * The 错题本 second opinion (#9, #25) in the shared run frame
 * (docs/design/llm-call-states.md): one stored sentence + span + the L1, one
 * request, status only, cancellable, settles exactly once as 认同 / 坚持 /
 * 不可用. It has no commit hook and writes no version, document, or journal
 * event. A failed or offline call is just the `unavailable` outcome.
 */
export interface SecondOpinionProvider {
  stream(input: {
    system: string
    prompt: string
    signal: AbortSignal
    /** A content byte arrived; resets the 45 s zero-bytes timeout. */
    onBytes: () => void
  }): Promise<SecondOpinionOutput>
}

export interface SecondOpinionSnapshot {
  profileId: string
  eventId: string
  /** The event's stored sentence; never re-derived from a document. */
  sentence: string
  targetStart: number
  targetEnd: number
  /** The profile's L1; the model writes its disagreement reason in it. */
  l1: string
  modelId: string
  /** The key read at run start; a retry reads the current record again. */
  apiKey: string | null
  connectionId: string
  endpointHost: string
  baseUrl: string
  prompt: { system: string; prompt: string }
  provider: SecondOpinionProvider
}

export interface SecondOpinionControllerDeps {
  loadSnapshot(input: { profileId: string; eventId: string }): Promise<SecondOpinionSnapshot>
  log(record: LogRecord): Promise<void>
  /** Success stamps; auth and model clear; every other outcome leaves it. */
  applyVerification?: (
    outcome: 'success' | 'auth' | 'model',
    snapshot: SecondOpinionSnapshot
  ) => Promise<void>
  onChanged(state: SecondOpinionState): void
  timers?: RunTimers
  newRunId?: () => string
}

export interface SecondOpinionIdentity {
  profileId: string
  eventId: string
}

export interface SecondOpinionCancelRequest extends SecondOpinionIdentity {
  runId: string
}

export interface SecondOpinionController {
  start(input: SecondOpinionIdentity): Promise<SecondOpinionState>
  cancel(input: SecondOpinionCancelRequest): Promise<SecondOpinionState>
  state(input: SecondOpinionIdentity): SecondOpinionState | null
  /** Resolves when the current run settles or cancels (or at once). */
  waitFor(input: SecondOpinionIdentity): Promise<SecondOpinionState | null>
}

interface ActiveRun {
  key: string
  state: SecondOpinionState
  abort: AbortController
  handles: Set<unknown>
  startedAt: number
  terminal: boolean
  slowReported: boolean
  resolveStarted: () => void
  waiters: Array<(state: SecondOpinionState) => void>
  snapshot: SecondOpinionSnapshot | null
  zeroTimer: unknown
}

const defaultTimers: RunTimers = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
}

function runKey(input: SecondOpinionIdentity): string {
  return `${input.profileId}:${input.eventId}`
}

function callRecord(
  snapshot: SecondOpinionSnapshot,
  elapsedMs: number,
  failure: RunFailure | null,
  providerMessage: string | null,
  httpStatus: number | null
): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'second-opinion',
    failureKind: failure?.kind ?? null,
    endpointHost: snapshot.endpointHost,
    model: snapshot.modelId,
    httpStatus,
    providerMessage,
    secrets: snapshot.apiKey ? [snapshot.apiKey] : [],
    elapsedMs
  }
}

export function createSecondOpinionController(
  deps: SecondOpinionControllerDeps
): SecondOpinionController {
  const timers = deps.timers ?? defaultTimers
  const newRunId = deps.newRunId ?? (() => randomUUID())
  const runs = new Map<string, ActiveRun>()

  function elapsed(run: ActiveRun): number {
    return Math.max(0, Math.round(timers.now() - run.startedAt))
  }

  function publish(run: ActiveRun, patch: Partial<SecondOpinionState>): SecondOpinionState {
    const next: SecondOpinionState = { ...run.state, ...patch, elapsedMs: elapsed(run) }
    run.state = next
    deps.onChanged(next)
    return next
  }

  function clearTimers(run: ActiveRun): void {
    for (const handle of run.handles) timers.clearTimeout(handle)
    run.handles.clear()
    if (run.zeroTimer !== undefined) {
      timers.clearTimeout(run.zeroTimer)
      run.zeroTimer = undefined
    }
  }

  function arm(run: ActiveRun, ms: number, callback: () => void): void {
    const handle = timers.setTimeout(() => {
      run.handles.delete(handle)
      callback()
    }, ms)
    run.handles.add(handle)
  }

  function finish(run: ActiveRun, patch: Partial<SecondOpinionState>): SecondOpinionState {
    run.terminal = true
    clearTimers(run)
    const state = publish(run, patch)
    run.resolveStarted()
    for (const waiter of run.waiters.splice(0)) waiter(state)
    return state
  }

  function reportFailure(run: ActiveRun, error: unknown): void {
    const elapsedMs = elapsed(run)
    const mapped = run.snapshot
      ? mapRunFailure(error, run.snapshot)
      : { failure: { kind: 'invalid' } as RunFailure, httpStatus: null, providerMessage: null }
    finish(run, {
      status: 'settled',
      outcome: 'unavailable',
      reasonL1: null,
      failure: mapped.failure
    })
    if (!run.snapshot) return
    void deps
      .log(
        callRecord(
          run.snapshot,
          elapsedMs,
          mapped.failure,
          mapped.providerMessage,
          mapped.httpStatus
        )
      )
      .catch(() => {})
    if (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model') {
      void deps.applyVerification?.(mapped.failure.kind, run.snapshot).catch(() => {})
    }
  }

  function timeout(run: ActiveRun): void {
    if (run.terminal) return
    const failure: RunFailure = { kind: 'timeout' }
    const elapsedMs = elapsed(run)
    run.abort.abort()
    finish(run, {
      status: 'settled',
      outcome: 'unavailable',
      reasonL1: null,
      failure
    })
    if (run.snapshot) {
      void deps
        .log(callRecord(run.snapshot, elapsedMs, failure, 'run timed out', null))
        .catch(() => {})
    }
  }

  function armZeroBytesTimer(run: ActiveRun): void {
    if (run.terminal) return
    if (run.zeroTimer !== undefined) timers.clearTimeout(run.zeroTimer)
    run.zeroTimer = timers.setTimeout(() => {
      run.zeroTimer = undefined
      timeout(run)
    }, RUN_ZERO_BYTES_MS)
  }

  async function execute(run: ActiveRun, input: SecondOpinionIdentity): Promise<void> {
    let snapshot: SecondOpinionSnapshot
    try {
      snapshot = await deps.loadSnapshot(input)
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

    run.resolveStarted()
    let output: SecondOpinionOutput
    try {
      output = SecondOpinionOutputSchema.parse(
        await snapshot.provider.stream({
          system: snapshot.prompt.system,
          prompt: snapshot.prompt.prompt,
          signal: run.abort.signal,
          onBytes: () => armZeroBytesTimer(run)
        })
      )
    } catch (error) {
      if (!run.terminal) reportFailure(run, error)
      return
    }
    if (run.terminal) return

    const verdict = secondOpinionVerdict(output)
    const elapsedMs = elapsed(run)
    finish(run, {
      status: 'settled',
      outcome: verdict.outcome,
      reasonL1: verdict.reasonL1,
      failure: null
    })
    void deps.log(callRecord(snapshot, elapsedMs, null, null, null)).catch(() => {})
    void deps.applyVerification?.('success', snapshot).catch(() => {})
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
          eventId: input.eventId,
          status: 'running',
          elapsedMs: 0,
          slow: false,
          outcome: null,
          reasonL1: null,
          failure: null
        },
        abort: new AbortController(),
        handles: new Set(),
        startedAt,
        terminal: false,
        slowReported: false,
        resolveStarted,
        waiters: [],
        snapshot: null,
        zeroTimer: undefined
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
      // Cancel after the settle is a no-op; an older run id cannot touch this one.
      if (run.terminal || run.state.runId !== input.runId) return Promise.resolve(run.state)

      run.abort.abort()
      const elapsedMs = elapsed(run)
      finish(run, {
        status: 'cancelled',
        outcome: null,
        reasonL1: null,
        failure: null
      })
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
