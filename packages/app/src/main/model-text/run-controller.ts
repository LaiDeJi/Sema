import { randomUUID } from 'node:crypto'
import {
  assessModelText,
  modelTextHitLengthCap,
  orderModelNotes,
  type ModelText,
  type ModelTextOutput,
  type ModelTextRunState,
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

/**
 * The model-text run engine (docs/design/model-text.md, ADR-0011), in the
 * shared run frame: one live run per `(profileId, topicKey)`, status only, a
 * single settle, and an atomic store write only on settle. The settled model
 * replaces the stored one one-way; a cancel or failure writes nothing and the
 * previous model stays. Generation basis (goal level, languages, variety,
 * target, guidance, prompt version, provider model/effort) is stamped onto
 * the stored record as provenance only.
 */
export interface ModelTextProvider {
  stream(input: {
    system: string
    prompt: string
    signal: AbortSignal
    onBytes: () => void
    onFinishReason?: (reason: string | null) => void
  }): Promise<ModelTextOutput>
}

export interface ModelTextSnapshot {
  profileId: string
  topicKey: string
  /** The stored record minus text/notes/provenance stamps the controller adds. */
  basis: ModelText['basis']
  topic: ModelText['topic']
  goalLevel: ModelText['goalLevel']
  guidance?: string
  modelId: string
  effort?: ModelText['effort']
  apiKey: string | null
  connectionId: string
  endpointHost: string
  baseUrl: string
  prompt: { system: string; prompt: string; version: string }
  provider: ModelTextProvider
}

export interface ModelTextStart {
  profileId: string
  topicKey: string
  /** Loads the immutable snapshot; the topic and guidance ride along. */
  loadSnapshot: () => Promise<ModelTextSnapshot>
}

export interface ModelTextCancelRequest {
  profileId: string
  topicKey: string
  runId: string
}

export interface ModelTextControllerDeps {
  log(record: LogRecord): Promise<void>
  applyVerification(outcome: VerificationOutcome, snapshot: ModelTextSnapshot): Promise<void>
  /** Persists the settled model atomically; throws leave the old model intact. */
  saveModel(snapshot: ModelTextSnapshot, model: ModelText): Promise<void>
  onChanged(state: ModelTextRunState): void
  timers?: RunTimers
  newRunId?: () => string
  now?: () => string
}

export interface ModelTextController {
  start(input: ModelTextStart): Promise<ModelTextRunState>
  cancel(input: ModelTextCancelRequest): Promise<ModelTextRunState>
  state(input: { profileId: string; topicKey: string }): ModelTextRunState | null
  waitFor(input: { profileId: string; topicKey: string }): Promise<ModelTextRunState | null>
}

interface ActiveRun {
  state: ModelTextRunState
  abort: AbortController
  startedAt: number
  terminal: boolean
  settling: boolean
  resolveStarted: () => void
  waiters: Array<(state: ModelTextRunState) => void>
  snapshot: ModelTextSnapshot | null
  clock: RunTimerSet | null
  finishReason: string | null
}

function ownerKey(profileId: string, topicKey: string): string {
  return `${profileId}\u0000${topicKey}`
}

function callRecord(
  snapshot: ModelTextSnapshot,
  elapsedMs: number,
  failure: RunFailure | null,
  providerMessage: string | null,
  httpStatus: number | null,
  finishReason: string | null,
  outputUnits: number | null,
  droppedNotes: number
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
    feature: 'model-text',
    promptVersion: snapshot.prompt.version,
    inputUnits: snapshot.topic.prompt.length,
    ...(outputUnits !== null ? { outputUnits } : {}),
    ...(droppedNotes > 0 ? { droppedNotes } : {}),
    finishReason
  }
}

export function createModelTextController(deps: ModelTextControllerDeps): ModelTextController {
  const timers = deps.timers ?? defaultRunTimers
  const newRunId = deps.newRunId ?? (() => randomUUID())
  const now = deps.now ?? (() => new Date().toISOString())
  const runs = new Map<string, ActiveRun>()

  function elapsed(run: ActiveRun): number {
    return Math.max(0, Math.round(timers.now() - run.startedAt))
  }

  function publish(run: ActiveRun, patch: Partial<ModelTextRunState>): ModelTextRunState {
    const next: ModelTextRunState = { ...run.state, ...patch }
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

  function finish(run: ActiveRun, patch: Partial<ModelTextRunState>): ModelTextRunState {
    run.terminal = true
    run.settling = false
    run.clock?.stop()
    const state = publish(run, { ...patch, settling: false })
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
    finish(run, { status: 'failed', model: null, failure: mapped.failure, elapsedMs })
    if (!run.snapshot) return
    void deps
      .log(
        callRecord(
          run.snapshot,
          elapsedMs,
          mapped.failure,
          mapped.providerMessage,
          mapped.httpStatus,
          run.finishReason,
          null,
          0
        )
      )
      .catch(() => {})
    if (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model') {
      void deps.applyVerification(mapped.failure.kind, run.snapshot).catch(() => {})
    }
  }

  function timeout(run: ActiveRun, reason: RunTimeoutReason): void {
    if (run.terminal) return
    const failure: RunFailure = { kind: 'timeout', timeoutReason: reason }
    const elapsedMs = elapsed(run)
    run.abort.abort()
    finish(run, { status: 'failed', model: null, failure, elapsedMs })
    if (run.snapshot) {
      void deps
        .log(
          callRecord(
            run.snapshot,
            elapsedMs,
            failure,
            `run timed out (${reason})`,
            null,
            run.finishReason,
            null,
            0
          )
        )
        .catch(() => {})
    }
  }

  /** Screen the model output, then stamp provenance and store it atomically. */
  async function commit(
    run: ActiveRun,
    snapshot: ModelTextSnapshot,
    output: ModelTextOutput
  ): Promise<void> {
    let model: ModelText
    let droppedNotes: number
    try {
      if (modelTextHitLengthCap(output.modelText, output.notesL1)) {
        throw new Error('invalid-model-text-content:length-cap')
      }
      const assessment = assessModelText({
        text: output.modelText,
        notesL1: output.notesL1,
        unit: snapshot.basis.unit,
        targetWords: snapshot.basis.targetWords
      })
      if (!assessment.complete) {
        throw new Error(`invalid-model-text-content:${assessment.reasons.join(',')}`)
      }
      const dropped = new Set(assessment.droppedNotes.map((note) => note.index))
      const kept = output.notesL1.filter((_, index) => !dropped.has(index))
      droppedNotes = assessment.droppedNotes.length
      model = {
        topicKey: snapshot.topicKey,
        topic: snapshot.topic,
        text: output.modelText,
        notesL1: orderModelNotes({ text: output.modelText, notesL1: kept }),
        ...(droppedNotes > 0 ? { notesWithheld: droppedNotes } : {}),
        goalLevel: snapshot.goalLevel,
        ...(snapshot.guidance !== undefined ? { guidance: snapshot.guidance } : {}),
        model: snapshot.modelId,
        ...(snapshot.effort !== undefined ? { effort: snapshot.effort } : {}),
        generatedAt: now(),
        promptVersion: snapshot.prompt.version,
        basis: snapshot.basis
      }
    } catch (error) {
      reportFailure(run, error)
      return
    }

    run.settling = true
    // The provider answered; the durable write is in flight. Publishing
    // `settling` withdraws Cancel (the Topics frame) so a late click cannot
    // promise an abort the atomic store will not honor.
    publish(run, { settling: true })
    try {
      await deps.saveModel(snapshot, model)
    } catch (error) {
      run.settling = false
      if (!run.terminal) reportFailure(run, error)
      return
    }
    run.settling = false
    if (run.terminal) return

    const elapsedMs = elapsed(run)
    finish(run, { status: 'settled', model, failure: null, elapsedMs })
    void deps.applyVerification('success', snapshot).catch(() => {})
    void deps
      .log(
        callRecord(
          snapshot,
          elapsedMs,
          null,
          null,
          null,
          run.finishReason,
          output.modelText.length,
          droppedNotes
        )
      )
      .catch(() => {})
  }

  async function execute(run: ActiveRun, input: ModelTextStart): Promise<void> {
    let snapshot: ModelTextSnapshot
    try {
      snapshot = await input.loadSnapshot()
    } catch (error) {
      reportFailure(run, error)
      return
    }
    run.snapshot = snapshot
    if (run.terminal) return
    // Stamp the snapshot's guidance onto run state so a failure Retry (this
    // mount or a rehydrated one) reruns the same snapshot, guidance included.
    if (snapshot.guidance !== undefined) publish(run, { guidance: snapshot.guidance })

    const clock = timerSet(run)
    clock.start()
    run.resolveStarted()

    let output: ModelTextOutput
    try {
      output = await snapshot.provider.stream({
        system: snapshot.prompt.system,
        prompt: snapshot.prompt.prompt,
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
    if (run.terminal) return
    clock.stop()
    await commit(run, snapshot, output)
  }

  return {
    async start(input) {
      const key = ownerKey(input.profileId, input.topicKey)
      const existing = runs.get(key)
      if (existing && !existing.terminal) return existing.state

      let resolveStarted!: () => void
      const started = new Promise<void>((resolve) => {
        resolveStarted = resolve
      })
      const run: ActiveRun = {
        state: {
          runId: newRunId(),
          profileId: input.profileId,
          topicKey: input.topicKey,
          status: 'running',
          elapsedMs: 0,
          slow: false,
          failure: null,
          model: null
        },
        abort: new AbortController(),
        startedAt: timers.now(),
        terminal: false,
        settling: false,
        resolveStarted,
        waiters: [],
        snapshot: null,
        clock: null,
        finishReason: null
      }
      runs.set(key, run)
      deps.onChanged(run.state)
      void execute(run, input)
      await started
      return run.state
    },

    cancel(input) {
      const run = runs.get(ownerKey(input.profileId, input.topicKey))
      if (!run) return Promise.reject(new Error('run-not-found'))
      if (run.terminal) return Promise.resolve(run.state)
      if (run.state.runId !== input.runId) return Promise.resolve(run.state)
      // The provider already answered; a cancel here would lose the settle
      // whose atomic write is in flight.
      if (run.settling) return Promise.resolve(run.state)

      run.abort.abort()
      const elapsedMs = elapsed(run)
      const state = finish(run, { status: 'cancelled', model: null, failure: null, elapsedMs })
      if (run.snapshot) {
        void deps
          .log(callRecord(run.snapshot, elapsedMs, null, null, null, run.finishReason, null, 0))
          .catch(() => {})
      }
      return Promise.resolve(state)
    },

    state(input) {
      return runs.get(ownerKey(input.profileId, input.topicKey))?.state ?? null
    },

    waitFor(input) {
      const run = runs.get(ownerKey(input.profileId, input.topicKey))
      if (!run) return Promise.resolve(null)
      if (run.terminal) return Promise.resolve(run.state)
      return new Promise((resolve) => {
        run.waiters.push(resolve)
      })
    }
  }
}
