import { randomUUID } from 'node:crypto'
import {
  DrillExerciseSchema,
  DrillSessionSchema,
  buildDrillGenerationMessages,
  buildDrillJudgeMessages,
  drillCounts,
  instructionNamesFix,
  isUnchangedAnswer,
  type DrillAttempt,
  type DrillExercise,
  type DrillGenerationState,
  type DrillJudgeState,
  type DrillLength,
  type DrillPreview,
  type DrillRoundState,
  type DrillScope,
  type DrillSession,
  type DrillSessionSummary,
  type JournalEvent,
  type ProfileSettings,
  type RunFailure,
  type RunTimeoutReason
} from '@sema/shared'
import { mapProviderFailure, type MappedFailure } from '../llm/failure'
import {
  createRunTimers,
  defaultRunTimers,
  type RunTimerSet,
  type RunTimers
} from '../llm/run-timers'
import type { VerificationOutcome } from '../llm/verification'
import type { LogRecord } from '../logging/log-writer'
import type { DrillProvider } from './provider'
import type { DrillStore } from './drill-store'
import { buildDrillSet, type DrillCandidate } from './set-builder'

/**
 * The drill service (docs/design/drill-mode.md).
 *
 * The journal is the only source. One generation call prepares a round; one
 * judging call settles one answer, and the unchanged sentence never leaves the
 * app. All work is in memory until `finish`, which writes one atomic session
 * record. A drill run never writes a document and never appends to the journal.
 */

export interface DrillCallContext {
  profile: Pick<ProfileSettings, 'l1' | 'targetLanguage' | 'level'>
  provider: DrillProvider
  modelId: string
  /** The key read at run start; redacted from any logged provider text. */
  apiKey: string | null
  connectionId: string
  /** URL host only, for the call log. */
  endpointHost: string
  baseUrl: string
}

export interface DrillServiceDeps {
  journal: { read(profileId: string): Promise<{ events: JournalEvent[] }> }
  /** Upgrade reconciliation before drill candidates are built. */
  reconcile?: (profileId: string) => Promise<{ events: JournalEvent[] }>
  drills: DrillStore
  /** Reads the profile, the saved connection, and the key at run start. */
  loadContext(profileId: string): Promise<DrillCallContext>
  log(record: LogRecord): Promise<void>
  applyVerification(outcome: VerificationOutcome, context: DrillCallContext): Promise<void>
  onGenerationChanged(state: DrillGenerationState): void
  /** Broadcasts every judge transition, including terminal ones. */
  onJudgeChanged?: (state: DrillJudgeState) => void
  now?: () => Date
  newId?: () => string
  timers?: RunTimers
}

export interface DrillPreviewRequest {
  profileId: string
  scope: DrillScope
  length: DrillLength
}

export type DrillGenerationRunRequest = DrillPreviewRequest

export interface DrillCancelOptions {
  profileId: string
  runId: string
}

export interface DrillJudgeOptions {
  profileId: string
  sessionId: string
  sourceEventId: string
  answer: string
  hintUsed: boolean
  runId: string
}

export interface DrillSkipOptions {
  profileId: string
  sessionId: string
  sourceEventId: string
  answer: string
  hintUsed: boolean
}

export interface DrillFinishOptions {
  profileId: string
  sessionId: string
}

export interface DrillFinishResult {
  session: DrillSession | null
  recorded: number
}

export interface DrillHistoryResult {
  sessions: DrillSessionSummary[]
  total: number
}

export interface DrillService {
  preview(request: DrillPreviewRequest): Promise<DrillPreview>
  start(request: DrillGenerationRunRequest): Promise<DrillGenerationState>
  cancel(options: DrillCancelOptions): Promise<DrillGenerationState>
  judge(options: DrillJudgeOptions): Promise<DrillJudgeState>
  cancelJudge(options: DrillCancelOptions): Promise<void>
  skip(options: DrillSkipOptions): Promise<DrillAttempt>
  finish(options: DrillFinishOptions): Promise<DrillFinishResult>
  abandon(options: DrillFinishOptions): Promise<void>
  get(options: DrillFinishOptions): Promise<DrillSession>
  history(profileId: string): Promise<DrillHistoryResult>
  /** The profile's live generation state, including a settled one, or null. */
  generationState(profileId: string): DrillGenerationState | null
  /** The live round by session, or the profile's most recent one, or null. */
  roundState(request: { profileId: string; sessionId?: string }): DrillRoundState | null
  /** The retained judge state for one run id, running or terminal, or null. */
  judgeState(runId: string): DrillJudgeState | null
}

interface ActiveRound {
  sessionId: string
  profileId: string
  scope: DrillScope
  chosenLength: DrillLength
  startedAt: string
  /** Creation order; breaks ties between rounds sharing a timestamp. */
  sequence: number
  /** Snapshot fields for a failure before a fresh context loads. */
  baseUrl: string
  endpointHost: string
  modelId: string
  apiKey: string | null
  exercises: DrillExercise[]
  /** Last attempt per exercise; a retry replaces the previous one. */
  attempts: Map<string, DrillAttempt>
}

interface GenerationRun {
  state: DrillGenerationState
  scope: DrillScope
  chosenLength: DrillLength
  candidates: DrillCandidate[]
  context: DrillCallContext
  abort: AbortController
  clock: RunTimerSet | null
  startedAt: number
  terminal: boolean
}

interface JudgeRun {
  profileId: string
  sessionId: string
  abort: AbortController
  clock: RunTimerSet | null
  slow: boolean
  timedOut: boolean
  timeoutReason: RunTimeoutReason | null
  cancelled: boolean
}

function logRecord(
  profileId: string,
  surface: LogRecord['surface'],
  context: { endpointHost: string; modelId: string; apiKey: string | null },
  elapsedMs: number,
  mapped: MappedFailure | null
): LogRecord {
  return {
    profileId,
    surface,
    failureKind: mapped ? mapped.failure.kind : null,
    endpointHost: context.endpointHost,
    model: context.modelId,
    httpStatus: mapped ? mapped.httpStatus : null,
    providerMessage: mapped ? mapped.providerMessage : null,
    secrets: context.apiKey ? [context.apiKey] : [],
    elapsedMs
  }
}

function invalidExercise(message: string): Error {
  return new Error(`invalid-drill-output:${message}`)
}

export function createDrillService(deps: DrillServiceDeps): DrillService {
  const timers = deps.timers ?? defaultRunTimers
  const now = deps.now ?? (() => new Date())
  const newId = deps.newId ?? (() => randomUUID())
  const isoNow = (): string => now().toISOString()
  const readJournal = (profileId: string): Promise<{ events: JournalEvent[] }> =>
    deps.reconcile ? deps.reconcile(profileId) : deps.journal.read(profileId)

  const rounds = new Map<string, ActiveRound>()
  const generationByProfile = new Map<string, GenerationRun>()
  /** In-flight aborts only; removed as soon as a judge settles. */
  const judgingRuns = new Map<string, JudgeRun>()
  /** Running and terminal states are retained for app-session rehydration. */
  const judgeStates = new Map<string, DrillJudgeState>()
  let roundSequence = 0

  function elapsedSince(startedAt: number): number {
    return Math.max(0, Math.round(timers.now() - startedAt))
  }

  function publish(run: GenerationRun, patch: Partial<DrillGenerationState>): DrillGenerationState {
    run.state = { ...run.state, ...patch }
    deps.onGenerationChanged(run.state)
    return run.state
  }

  function publishJudge(state: DrillJudgeState): DrillJudgeState {
    judgeStates.set(state.runId, state)
    deps.onJudgeChanged?.(state)
    return state
  }

  /** The first terminal state wins; a late cancel must not republish a verdict. */
  function settleJudge(state: DrillJudgeState): DrillJudgeState {
    const current = judgeStates.get(state.runId)
    if (current && current.status !== 'running') return current
    return publishJudge(state)
  }

  function liveJudgeRunId(round: ActiveRound): string | null {
    let current: string | null = null
    for (const [runId, run] of judgingRuns) {
      if (run.sessionId === round.sessionId && run.profileId === round.profileId) current = runId
    }
    return current
  }

  function toRoundState(round: ActiveRound): DrillRoundState {
    return {
      sessionId: round.sessionId,
      profileId: round.profileId,
      scope: round.scope,
      chosenLength: round.chosenLength,
      startedAt: round.startedAt,
      exercises: round.exercises,
      attempts: round.exercises
        .map((exercise) => round.attempts.get(exercise.sourceEventId))
        .filter((attempt): attempt is DrillAttempt => attempt !== undefined),
      judgeRunId: liveJudgeRunId(round)
    }
  }

  function generationClock(run: GenerationRun): RunTimerSet {
    if (!run.clock) {
      run.clock = createRunTimers(timers, {
        onSlow: () => publish(run, { slow: true }),
        onTimeout: (reason) => timeoutGeneration(run, reason),
        inactive: () => run.terminal
      })
    }
    return run.clock
  }

  function settleGeneration(
    run: GenerationRun,
    patch: Partial<DrillGenerationState>
  ): DrillGenerationState {
    run.terminal = true
    run.clock?.stop()
    return publish(run, patch)
  }

  function timeoutGeneration(run: GenerationRun, reason: RunTimeoutReason): void {
    if (run.terminal) return
    run.abort.abort()
    if (run.terminal) return
    const mapped = {
      failure: { kind: 'timeout', timeoutReason: reason } as RunFailure,
      httpStatus: null,
      providerMessage: `run timed out (${reason})`
    }
    settleGeneration(run, {
      status: 'failed',
      failure: mapped.failure,
      sessionId: null,
      exercises: []
    })
    void deps
      .log(
        logRecord(run.state.profileId, 'drills', run.context, elapsedSince(run.startedAt), mapped)
      )
      .catch(() => {})
  }

  function failGeneration(run: GenerationRun, error: unknown): void {
    if (run.terminal) return
    const mapped = mapProviderFailure(error, run.context.baseUrl)
    settleGeneration(run, {
      status: 'failed',
      failure: mapped.failure,
      sessionId: null,
      exercises: []
    })
    const elapsedMs = elapsedSince(run.startedAt)
    void deps
      .log(logRecord(run.state.profileId, 'drills', run.context, elapsedMs, mapped))
      .catch(() => {})
    if (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model') {
      void deps.applyVerification(mapped.failure.kind, run.context).catch(() => {})
    }
  }

  function exercisesFromOutput(
    candidates: readonly DrillCandidate[],
    output: { exercises: { sourceEventId: string; instructionL1: string }[] }
  ): DrillExercise[] {
    const instructions = new Map<string, string>()
    for (const entry of output.exercises) {
      if (instructions.has(entry.sourceEventId)) {
        throw invalidExercise('duplicate-instruction')
      }
      instructions.set(entry.sourceEventId, entry.instructionL1)
    }
    // One exercise per selected event: no extras, no omissions.
    if (instructions.size !== candidates.length) {
      throw invalidExercise('exercise-count')
    }
    return candidates.map((candidate) => {
      const instruction = instructions.get(candidate.sourceEventId)
      if (instruction === undefined) throw invalidExercise('missing-instruction')
      if (instructionNamesFix(instruction, candidate.suggestedFix)) {
        throw invalidExercise('instruction-names-fix')
      }
      return DrillExerciseSchema.parse({ ...candidate, instructionL1: instruction })
    })
  }

  async function executeGeneration(run: GenerationRun): Promise<void> {
    const messages = buildDrillGenerationMessages({
      l1: run.context.profile.l1,
      targetLanguage: run.context.profile.targetLanguage,
      level: run.context.profile.level,
      exercises: run.candidates.map((candidate) => ({
        sourceEventId: candidate.sourceEventId,
        category: candidate.category,
        sentence: candidate.sentence,
        targetStart: candidate.targetStart,
        targetEnd: candidate.targetEnd
      }))
    })

    const clock = generationClock(run)
    clock.start()

    let output: Awaited<ReturnType<DrillProvider['generate']>>
    try {
      output = await run.context.provider.generate({
        system: messages.system,
        prompt: messages.prompt,
        signal: run.abort.signal,
        onBytes: () => clock.bytes(),
        onPartial: (partial) => {
          if (run.terminal) return
          const exercises = (partial as { exercises?: unknown } | null)?.exercises
          const count = Array.isArray(exercises) ? exercises.length : 0
          const prepared = Math.min(count, run.state.total)
          if (prepared > run.state.prepared) publish(run, { prepared })
        }
      })
    } catch (error) {
      if (run.terminal) return
      clock.stop()
      failGeneration(run, error)
      return
    }
    if (run.terminal) return
    clock.stop()

    if (output.exercises.length === 0) {
      // A real run with nothing to show is a neutral dead end, not a failure.
      settleGeneration(run, {
        status: 'empty',
        prepared: 0,
        sessionId: null,
        exercises: []
      })
      void deps
        .log(
          logRecord(run.state.profileId, 'drills', run.context, elapsedSince(run.startedAt), null)
        )
        .catch(() => {})
      void deps.applyVerification('success', run.context).catch(() => {})
      return
    }

    let exercises: DrillExercise[]
    try {
      exercises = exercisesFromOutput(run.candidates, output)
    } catch (error) {
      failGeneration(run, error)
      return
    }
    if (run.terminal) return

    const sessionId = newId()
    rounds.set(sessionId, {
      sessionId,
      profileId: run.state.profileId,
      scope: run.scope,
      chosenLength: run.chosenLength,
      startedAt: isoNow(),
      sequence: ++roundSequence,
      baseUrl: run.context.baseUrl,
      endpointHost: run.context.endpointHost,
      modelId: run.context.modelId,
      apiKey: run.context.apiKey,
      exercises,
      attempts: new Map()
    })
    settleGeneration(run, {
      status: 'ready',
      prepared: exercises.length,
      sessionId,
      exercises
    })
    const elapsedMs = elapsedSince(run.startedAt)
    void deps
      .log(logRecord(run.state.profileId, 'drills', run.context, elapsedMs, null))
      .catch(() => {})
    void deps.applyVerification('success', run.context).catch(() => {})
  }

  async function finishRound(round: ActiveRound): Promise<DrillFinishResult> {
    const attempts = round.exercises
      .map((exercise) => round.attempts.get(exercise.sourceEventId))
      .filter((attempt): attempt is DrillAttempt => attempt !== undefined)
    if (attempts.length === 0) {
      rounds.delete(round.sessionId)
      return { session: null, recorded: 0 }
    }
    const session = DrillSessionSchema.parse({
      schemaVersion: 1,
      id: round.sessionId,
      profileId: round.profileId,
      scope: round.scope,
      chosenLength: round.chosenLength,
      actualLength: round.exercises.length,
      endedEarly: attempts.length < round.exercises.length,
      startedAt: round.startedAt,
      endedAt: isoNow(),
      sourceEventIds: round.exercises.map((exercise) => exercise.sourceEventId),
      counts: drillCounts(attempts),
      attempts
    })
    await deps.drills.save(session)
    rounds.delete(round.sessionId)
    return { session, recorded: attempts.length }
  }

  function findRound(profileId: string, sessionId: string): ActiveRound {
    const round = rounds.get(sessionId)
    if (!round || round.profileId !== profileId) throw new Error('drill-session-missing')
    return round
  }

  function findExercise(round: ActiveRound, sourceEventId: string): DrillExercise {
    const exercise = round.exercises.find((entry) => entry.sourceEventId === sourceEventId)
    if (!exercise) throw new Error('drill-exercise-missing')
    return exercise
  }

  function judgeClock(
    run: JudgeRun,
    runId: string,
    timeout: (reason: RunTimeoutReason) => void
  ): RunTimerSet {
    if (!run.clock) {
      run.clock = createRunTimers(timers, {
        onSlow: () => {
          run.slow = true
          const current = judgeStates.get(runId)
          if (current && current.status === 'running') publishJudge({ ...current, slow: true })
        },
        onTimeout: timeout,
        inactive: () => run.timedOut || run.cancelled
      })
    }
    return run.clock
  }

  return {
    async preview(request) {
      const [{ events }, attemptedSentences, sessions] = await Promise.all([
        readJournal(request.profileId),
        deps.drills.attemptedSentences(request.profileId),
        deps.drills.list(request.profileId)
      ])
      const set = buildDrillSet({
        events,
        scope: request.scope,
        length: request.length,
        now: now(),
        attemptedSentences
      })
      return {
        scope: request.scope,
        chosenLength: request.length,
        roundLength: set.roundLength,
        capped: set.roundLength < request.length,
        eligible: set.eligible,
        excluded: set.excluded,
        journalTotal: set.journalTotal,
        categories: set.categories,
        practiceCount: sessions.length
      }
    },

    async start(request) {
      const running = generationByProfile.get(request.profileId)
      if (running && !running.terminal) return running.state

      // A round left unfinished loses nothing: earlier results are saved first.
      const openRound = [...rounds.values()].find((round) => round.profileId === request.profileId)
      if (openRound) {
        if (openRound.attempts.size > 0) await finishRound(openRound)
        else rounds.delete(openRound.sessionId)
      }

      const [{ events }, attemptedSentences, context] = await Promise.all([
        readJournal(request.profileId),
        deps.drills.attemptedSentences(request.profileId),
        deps.loadContext(request.profileId)
      ])
      const set = buildDrillSet({
        events,
        scope: request.scope,
        length: request.length,
        now: now(),
        attemptedSentences
      })

      const run: GenerationRun = {
        state: {
          runId: newId(),
          profileId: request.profileId,
          status: 'running',
          prepared: 0,
          total: set.roundLength,
          slow: false,
          failure: null,
          sessionId: null,
          exercises: []
        },
        scope: request.scope,
        chosenLength: request.length,
        candidates: set.candidates,
        context,
        abort: new AbortController(),
        clock: null,
        startedAt: timers.now(),
        terminal: false
      }
      generationByProfile.set(request.profileId, run)
      deps.onGenerationChanged(run.state)

      if (set.roundLength === 0) {
        settleGeneration(run, { status: 'empty', total: 0 })
        return run.state
      }

      void executeGeneration(run).catch((error: unknown) => failGeneration(run, error))
      return run.state
    },

    cancel(options) {
      const run = generationByProfile.get(options.profileId)
      if (!run) return Promise.reject(new Error('run-not-found'))
      if (run.terminal || run.state.runId !== options.runId) return Promise.resolve(run.state)
      run.abort.abort()
      const elapsedMs = elapsedSince(run.startedAt)
      settleGeneration(run, {
        status: 'cancelled',
        failure: null,
        sessionId: null,
        exercises: []
      })
      void deps
        .log(logRecord(run.state.profileId, 'drills', run.context, elapsedMs, null))
        .catch(() => {})
      return Promise.resolve(run.state)
    },

    async judge(options) {
      const round = findRound(options.profileId, options.sessionId)
      const exercise = findExercise(round, options.sourceEventId)
      const runningState: DrillJudgeState = {
        runId: options.runId,
        profileId: options.profileId,
        sourceEventId: options.sourceEventId,
        status: 'running',
        slow: false,
        judgement: null,
        failure: null
      }

      // There is nothing for the model to judge: no request leaves the app.
      if (isUnchangedAnswer(exercise.sentence, options.answer)) {
        publishJudge(runningState)
        return settleJudge({ ...runningState, status: 'unchanged' })
      }

      if (judgingRuns.has(options.runId)) throw new Error('drill-judge-running')
      publishJudge(runningState)
      const judgeRun: JudgeRun = {
        profileId: options.profileId,
        sessionId: round.sessionId,
        abort: new AbortController(),
        clock: null,
        slow: false,
        timedOut: false,
        timeoutReason: null,
        cancelled: false
      }
      judgingRuns.set(options.runId, judgeRun)
      const startedAt = timers.now()

      function timeout(reason: RunTimeoutReason): void {
        if (judgeRun.timedOut) return
        judgeRun.timedOut = true
        judgeRun.timeoutReason = reason
        judgeRun.abort.abort()
      }

      let clock: RunTimerSet | null = null
      let context: DrillCallContext | null = null
      try {
        context = await deps.loadContext(options.profileId)
        const callContext = context
        if (judgeRun.cancelled) {
          return settleJudge({ ...runningState, slow: judgeRun.slow, status: 'cancelled' })
        }
        clock = judgeClock(judgeRun, options.runId, timeout)
        clock.start()

        const messages = buildDrillJudgeMessages({
          l1: callContext.profile.l1,
          targetLanguage: callContext.profile.targetLanguage,
          level: callContext.profile.level,
          category: exercise.category,
          sentence: exercise.sentence,
          targetStart: exercise.targetStart,
          targetEnd: exercise.targetEnd,
          answer: options.answer,
          suggestedFix: exercise.suggestedFix
        })
        const judgement = await callContext.provider.judge({
          system: messages.system,
          prompt: messages.prompt,
          signal: judgeRun.abort.signal,
          onBytes: () => clock?.bytes(),
          onPartial: () => {}
        })
        clock.stop()

        if (judgeRun.timedOut) throw new Error('judge-timeout')
        if (judgeRun.cancelled) {
          return settleJudge({ ...runningState, slow: judgeRun.slow, status: 'cancelled' })
        }

        const previous = round.attempts.get(exercise.sourceEventId)
        round.attempts.set(exercise.sourceEventId, {
          sourceEventId: exercise.sourceEventId,
          category: exercise.category,
          sentence: exercise.sentence,
          targetStart: exercise.targetStart,
          targetEnd: exercise.targetEnd,
          instructionL1: exercise.instructionL1,
          filedAt: exercise.filedAt,
          documentTitle: exercise.documentTitle,
          answer: options.answer,
          status: 'judged',
          verdict: judgement.verdict,
          noteL1: judgement.noteL1,
          hintUsed: (previous?.hintUsed ?? false) || options.hintUsed,
          suggestedFix: exercise.suggestedFix,
          explanationL1: exercise.explanationL1,
          answeredAt: isoNow()
        })

        void deps
          .log(logRecord(options.profileId, 'drills', callContext, elapsedSince(startedAt), null))
          .catch(() => {})
        void deps.applyVerification('success', callContext).catch(() => {})

        return settleJudge({
          ...runningState,
          slow: judgeRun.slow,
          status: 'judged',
          judgement
        })
      } catch (error) {
        clock?.stop()
        const failureContext = context ?? {
          endpointHost: round.endpointHost,
          modelId: round.modelId,
          apiKey: round.apiKey
        }
        if (judgeRun.cancelled) {
          return settleJudge({ ...runningState, slow: judgeRun.slow, status: 'cancelled' })
        }
        const mapped = judgeRun.timedOut
          ? {
              failure: {
                kind: 'timeout',
                ...(judgeRun.timeoutReason !== null
                  ? { timeoutReason: judgeRun.timeoutReason }
                  : {})
              } as RunFailure,
              httpStatus: null,
              providerMessage: `judge timed out (${judgeRun.timeoutReason ?? 'unknown'})`
            }
          : mapProviderFailure(error, context?.baseUrl ?? round.baseUrl)
        void deps
          .log(
            logRecord(options.profileId, 'drills', failureContext, elapsedSince(startedAt), mapped)
          )
          .catch(() => {})
        if (context && (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model')) {
          void deps.applyVerification(mapped.failure.kind, context).catch(() => {})
        }
        return settleJudge({
          ...runningState,
          slow: judgeRun.slow,
          status: 'failed',
          failure: mapped.failure
        })
      } finally {
        clock?.stop()
        judgingRuns.delete(options.runId)
      }
    },

    cancelJudge(options) {
      const run = judgingRuns.get(options.runId)
      if (!run || run.profileId !== options.profileId) return Promise.resolve()
      if (run.cancelled || run.timedOut) return Promise.resolve()
      run.cancelled = true
      run.abort.abort()
      const current = judgeStates.get(options.runId)
      if (current?.status === 'running') {
        publishJudge({ ...current, status: 'cancelled', judgement: null, failure: null })
      }
      return Promise.resolve()
    },

    skip(options) {
      const round = findRound(options.profileId, options.sessionId)
      const exercise = findExercise(round, options.sourceEventId)
      const previous = round.attempts.get(exercise.sourceEventId)
      const attempt: DrillAttempt = {
        sourceEventId: exercise.sourceEventId,
        category: exercise.category,
        sentence: exercise.sentence,
        targetStart: exercise.targetStart,
        targetEnd: exercise.targetEnd,
        instructionL1: exercise.instructionL1,
        filedAt: exercise.filedAt,
        documentTitle: exercise.documentTitle,
        answer: options.answer,
        status: 'skipped',
        verdict: null,
        noteL1: null,
        hintUsed: (previous?.hintUsed ?? false) || options.hintUsed,
        suggestedFix: exercise.suggestedFix,
        explanationL1: exercise.explanationL1,
        answeredAt: isoNow()
      }
      round.attempts.set(exercise.sourceEventId, attempt)
      return Promise.resolve(attempt)
    },

    async finish(options) {
      const round = rounds.get(options.sessionId)
      if (!round || round.profileId !== options.profileId) {
        try {
          const session = await deps.drills.get(options.profileId, options.sessionId)
          return { session, recorded: session.counts.recorded }
        } catch {
          return { session: null, recorded: 0 }
        }
      }
      return finishRound(round)
    },

    abandon(options) {
      const round = rounds.get(options.sessionId)
      if (!round || round.profileId !== options.profileId) return Promise.resolve()
      rounds.delete(options.sessionId)
      return Promise.resolve()
    },

    get(options) {
      return deps.drills.get(options.profileId, options.sessionId)
    },

    async history(profileId) {
      const sessions = await deps.drills.list(profileId)
      return { sessions, total: sessions.length }
    },

    generationState(profileId) {
      return generationByProfile.get(profileId)?.state ?? null
    },

    roundState(request) {
      if (request.sessionId !== undefined) {
        const round = rounds.get(request.sessionId)
        if (!round || round.profileId !== request.profileId) return null
        return toRoundState(round)
      }
      const live = [...rounds.values()]
        .filter((round) => round.profileId === request.profileId)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.sequence - a.sequence)
      const round = live[0]
      return round ? toRoundState(round) : null
    },

    judgeState(runId) {
      return judgeStates.get(runId) ?? null
    }
  }
}
