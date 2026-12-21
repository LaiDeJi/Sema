import {
  MODEL_NOTE_MAX_CHARS,
  ModelAttemptNoteOutputSchema,
  type ModelAttemptNoteOutput,
  type ModelTextAttemptNoteState,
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

/**
 * The typing practice's opt-in note, in the shared run frame (ADR-0011, the
 * shadow-judgement pattern): one attempt, one call, one short L1 note,
 * settling exactly once. It writes nothing anywhere — the attempt is renderer
 * session state and never reaches disk, a journal, or a log.
 */
export interface ModelAttemptNoteProvider {
  stream(input: {
    system: string
    prompt: string
    signal: AbortSignal
    onBytes: () => void
    onFinishReason?: (reason: string | null) => void
  }): Promise<ModelAttemptNoteOutput>
}

export interface ModelAttemptNoteSnapshot {
  profileId: string
  topicKey: string
  attemptUnits: number
  modelId: string
  apiKey: string | null
  connectionId: string
  endpointHost: string
  baseUrl: string
  prompt: { system: string; prompt: string; version: string }
  provider: ModelAttemptNoteProvider
}

export interface ModelAttemptNoteStart {
  profileId: string
  topicKey: string
  attempt: string
  /** Renderer-generated so cancel can address the call before it settles. */
  runId: string
}

export interface ModelAttemptNoteControllerDeps {
  loadSnapshot(input: ModelAttemptNoteStart): Promise<ModelAttemptNoteSnapshot>
  log(record: LogRecord): Promise<void>
  applyVerification?: (
    outcome: 'success' | 'auth' | 'model',
    snapshot: ModelAttemptNoteSnapshot
  ) => Promise<void>
  onChanged(state: ModelTextAttemptNoteState): void
  timers?: RunTimers
}

export interface ModelAttemptNoteController {
  start(input: ModelAttemptNoteStart): Promise<ModelTextAttemptNoteState>
  cancel(input: { runId: string }): Promise<ModelTextAttemptNoteState>
  state(runId: string): ModelTextAttemptNoteState | null
  waitFor(runId: string): Promise<ModelTextAttemptNoteState | null>
}

interface ActiveRun {
  state: ModelTextAttemptNoteState
  abort: AbortController
  startedAt: number
  terminal: boolean
  resolveStarted: () => void
  waiters: Array<(state: ModelTextAttemptNoteState) => void>
  snapshot: ModelAttemptNoteSnapshot | null
  clock: RunTimerSet | null
  finishReason: string | null
}

function callRecord(
  snapshot: ModelAttemptNoteSnapshot,
  elapsedMs: number,
  failure: RunFailure | null,
  providerMessage: string | null,
  httpStatus: number | null,
  finishReason: string | null
): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'model-text',
    failureKind: failure?.kind ?? null,
    endpointHost: snapshot.endpointHost,
    model: snapshot.modelId,
    httpStatus,
    providerMessage,
    secrets: snapshot.apiKey ? [snapshot.apiKey] : [],
    elapsedMs,
    feature: 'model-attempt-note',
    promptVersion: snapshot.prompt.version,
    inputUnits: snapshot.attemptUnits,
    finishReason
  }
}

export function createModelAttemptNoteController(
  deps: ModelAttemptNoteControllerDeps
): ModelAttemptNoteController {
  const timers = deps.timers ?? defaultRunTimers
  const runs = new Map<string, ActiveRun>()

  function elapsed(run: ActiveRun): number {
    return Math.max(0, Math.round(timers.now() - run.startedAt))
  }

  function publish(
    run: ActiveRun,
    patch: Partial<ModelTextAttemptNoteState>
  ): ModelTextAttemptNoteState {
    const next: ModelTextAttemptNoteState = { ...run.state, ...patch }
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

  function finish(
    run: ActiveRun,
    patch: Partial<ModelTextAttemptNoteState>
  ): ModelTextAttemptNoteState {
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
    finish(run, { status: 'failed', note: null, failure: mapped.failure })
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
    finish(run, { status: 'failed', note: null, failure })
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

  async function execute(run: ActiveRun, input: ModelAttemptNoteStart): Promise<void> {
    let snapshot: ModelAttemptNoteSnapshot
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

    let output: ModelAttemptNoteOutput
    try {
      output = ModelAttemptNoteOutputSchema.parse(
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
      // At-cap reads as a silently cut answer (ADR-0006, CODING_STANDARDS):
      // reject it at finalize like an unusable note, never settle it.
      if (output.noteL1.length >= MODEL_NOTE_MAX_CHARS) {
        throw new Error('invalid-model-attempt-note:length-cap')
      }
    } catch (error) {
      if (!run.terminal) reportFailure(run, error)
      return
    }
    if (run.terminal) return
    clock.stop()

    const elapsedMs = elapsed(run)
    finish(run, { status: 'noted', slow: run.state.slow, note: output, failure: null })
    void deps
      .log(callRecord(snapshot, elapsedMs, null, null, null, run.finishReason))
      .catch(() => {})
    void deps.applyVerification?.('success', snapshot).catch(() => {})
  }

  return {
    async start(input) {
      const existing = runs.get(input.runId)
      if (existing) return existing.state

      let resolveStarted!: () => void
      const started = new Promise<void>((resolve) => {
        resolveStarted = resolve
      })
      const run: ActiveRun = {
        state: {
          runId: input.runId,
          profileId: input.profileId,
          topicKey: input.topicKey,
          status: 'running',
          slow: false,
          note: null,
          failure: null
        },
        abort: new AbortController(),
        startedAt: timers.now(),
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
      if (run.terminal) return Promise.resolve(run.state)

      run.abort.abort()
      const elapsedMs = elapsed(run)
      const state = finish(run, { status: 'cancelled', note: null, failure: null })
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
