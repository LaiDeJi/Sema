import {
  ShadowJudgementSchema,
  type RunFailure,
  type RunTimeoutReason,
  type ShadowJudgeState,
  type ShadowJudgement
} from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import { mapProviderFailure } from '../llm/failure'
import {
  createRunTimers,
  defaultRunTimers,
  type RunTimerSet,
  type RunTimers
} from '../llm/run-timers'

/**
 * The 自己写一遍 opt-in judgement in the shared run frame
 * (docs/design/llm-call-states.md): one attempt, one model call, status only,
 * cancellable, settling exactly once as judged, cancelled, or failed. It never
 * writes a document, version, journal event, or practice record; the attempt
 * exists only in the renderer session. The run id is renderer-supplied so a
 * cancel can address the call before it settles, the same pattern as drills.
 */
export interface ShadowJudgeProvider {
  stream(input: {
    system: string
    prompt: string
    signal: AbortSignal
    /** Provider activity arrived; resets the 45 s zero-bytes window. */
    onBytes: () => void
    /** Safe run metadata: the terminal provider reason, never content. */
    onFinishReason?: (reason: string | null) => void
  }): Promise<ShadowJudgement>
}

export interface ShadowJudgeSnapshot {
  profileId: string
  documentId: string
  documentVersionId: string
  /** The attempt's writing-unit count for the call log; no text is logged. */
  attemptUnits: number
  modelId: string
  /** The key read at run start; a retry reads the current record again. */
  apiKey: string | null
  connectionId: string
  endpointHost: string
  baseUrl: string
  prompt: { system: string; prompt: string; version: string }
  provider: ShadowJudgeProvider
}

export interface ShadowJudgeStart {
  profileId: string
  documentId: string
  documentVersionId: string
  attempt: string
  /** Renderer-generated so cancel can address the call before it settles. */
  runId: string
}

export interface ShadowJudgeCancelRequest {
  runId: string
}

export interface ShadowJudgeControllerDeps {
  loadSnapshot(input: ShadowJudgeStart): Promise<ShadowJudgeSnapshot>
  log(record: LogRecord): Promise<void>
  /** Success stamps; auth and model clear; every other outcome leaves it. */
  applyVerification?: (
    outcome: 'success' | 'auth' | 'model',
    snapshot: ShadowJudgeSnapshot
  ) => Promise<void>
  onChanged(state: ShadowJudgeState): void
  timers?: RunTimers
}

export interface ShadowJudgeController {
  start(input: ShadowJudgeStart): Promise<ShadowJudgeState>
  cancel(input: ShadowJudgeCancelRequest): Promise<ShadowJudgeState>
  /** The retained state for one run id, running or terminal, or null. */
  state(runId: string): ShadowJudgeState | null
  /** Resolves when the run settles or is cancelled (or at once). */
  waitFor(runId: string): Promise<ShadowJudgeState | null>
}

interface ActiveRun {
  state: ShadowJudgeState
  abort: AbortController
  startedAt: number
  terminal: boolean
  resolveStarted: () => void
  waiters: Array<(state: ShadowJudgeState) => void>
  snapshot: ShadowJudgeSnapshot | null
  clock: RunTimerSet | null
  finishReason: string | null
}

function callRecord(
  snapshot: ShadowJudgeSnapshot,
  elapsedMs: number,
  failure: RunFailure | null,
  providerMessage: string | null,
  httpStatus: number | null,
  finishReason: string | null
): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'feedback',
    failureKind: failure?.kind ?? null,
    endpointHost: snapshot.endpointHost,
    model: snapshot.modelId,
    httpStatus,
    providerMessage,
    secrets: snapshot.apiKey ? [snapshot.apiKey] : [],
    elapsedMs,
    feature: 'shadow-judge',
    mode: 'improvement',
    promptVersion: snapshot.prompt.version,
    inputUnits: snapshot.attemptUnits,
    finishReason
  }
}

export function createShadowJudgeController(
  deps: ShadowJudgeControllerDeps
): ShadowJudgeController {
  const timers = deps.timers ?? defaultRunTimers
  const runs = new Map<string, ActiveRun>()

  function elapsed(run: ActiveRun): number {
    return Math.max(0, Math.round(timers.now() - run.startedAt))
  }

  function publish(run: ActiveRun, patch: Partial<ShadowJudgeState>): ShadowJudgeState {
    const next: ShadowJudgeState = { ...run.state, ...patch }
    run.state = next
    deps.onChanged(next)
    return next
  }

  function timerSet(run: ActiveRun): RunTimerSet {
    if (!run.clock) {
      run.clock = createRunTimers(timers, {
        onSlow: () => publish(run, { slow: true }),
        onTimeout: (reason) => timeout(run, reason),
        inactive: () => run.terminal
      })
    }
    return run.clock
  }

  function finish(run: ActiveRun, patch: Partial<ShadowJudgeState>): ShadowJudgeState {
    run.terminal = true
    run.clock?.stop()
    const state = publish(run, patch)
    run.resolveStarted()
    for (const waiter of run.waiters.splice(0)) waiter(state)
    return state
  }

  function reportFailure(run: ActiveRun, error: unknown): void {
    if (run.terminal) return
    const elapsedMs = elapsed(run)
    const mapped = run.snapshot
      ? mapProviderFailure(error, run.snapshot.baseUrl)
      : { failure: { kind: 'invalid' } as RunFailure, httpStatus: null, providerMessage: null }
    finish(run, {
      status: 'failed',
      judgement: null,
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
          mapped.httpStatus,
          run.finishReason
        )
      )
      .catch(() => {})
    if (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model') {
      void deps.applyVerification?.(mapped.failure.kind, run.snapshot).catch(() => {})
    }
  }

  function timeout(run: ActiveRun, reason: RunTimeoutReason): void {
    if (run.terminal) return
    const failure: RunFailure = { kind: 'timeout', timeoutReason: reason }
    const elapsedMs = elapsed(run)
    run.abort.abort()
    finish(run, { status: 'failed', judgement: null, failure })
    if (run.snapshot) {
      void deps
        .log(
          callRecord(
            run.snapshot,
            elapsedMs,
            failure,
            `run timed out (${reason})`,
            null,
            run.finishReason
          )
        )
        .catch(() => {})
    }
  }

  async function execute(run: ActiveRun, input: ShadowJudgeStart): Promise<void> {
    let snapshot: ShadowJudgeSnapshot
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
    let output: ShadowJudgement
    try {
      output = ShadowJudgementSchema.parse(
        await snapshot.provider.stream({
          system: snapshot.prompt.system,
          prompt: snapshot.prompt.prompt,
          signal: run.abort.signal,
          onBytes: () => clock.bytes(),
          onFinishReason: (reason) => {
            run.finishReason = reason
          }
        })
      )
    } catch (error) {
      if (!run.terminal) reportFailure(run, error)
      return
    }
    if (run.terminal) return
    clock.stop()

    const elapsedMs = elapsed(run)
    finish(run, {
      status: 'judged',
      slow: run.state.slow,
      judgement: output,
      failure: null
    })
    void deps
      .log(callRecord(snapshot, elapsedMs, null, null, null, run.finishReason))
      .catch(() => {})
    void deps.applyVerification?.('success', snapshot).catch(() => {})
  }

  return {
    async start(input) {
      const existing = runs.get(input.runId)
      if (existing) return existing.state

      const startedAt = timers.now()
      let resolveStarted!: () => void
      const started = new Promise<void>((resolve) => {
        resolveStarted = resolve
      })
      const run: ActiveRun = {
        state: {
          runId: input.runId,
          profileId: input.profileId,
          documentVersionId: input.documentVersionId,
          status: 'running',
          slow: false,
          judgement: null,
          failure: null
        },
        abort: new AbortController(),
        startedAt,
        terminal: false,
        resolveStarted,
        waiters: [],
        snapshot: null,
        clock: null,
        finishReason: null
      }
      runs.set(input.runId, run)
      deps.onChanged(run.state)
      void execute(run, input)
      await started
      return run.state
    },

    cancel(input) {
      const run = runs.get(input.runId)
      if (!run) return Promise.reject(new Error('run-not-found'))
      // Cancel after the settle is a no-op; the run id is already final.
      if (run.terminal) return Promise.resolve(run.state)

      run.abort.abort()
      const elapsedMs = elapsed(run)
      const state = finish(run, {
        status: 'cancelled',
        judgement: null,
        failure: null
      })
      if (run.snapshot) {
        void deps
          .log(callRecord(run.snapshot, elapsedMs, null, null, null, run.finishReason))
          .catch(() => {})
      }
      return Promise.resolve(state)
    },

    state(runId) {
      return runs.get(runId)?.state ?? null
    },

    waitFor(runId) {
      const run = runs.get(runId)
      if (!run) return Promise.resolve(null)
      if (run.terminal) return Promise.resolve(run.state)
      return new Promise((resolve) => {
        run.waiters.push(resolve)
      })
    }
  }
}
