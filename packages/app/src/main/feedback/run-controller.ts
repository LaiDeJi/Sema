import { randomUUID } from 'node:crypto'
import {
  anchorFeedbackIssues,
  attachFramework,
  assignIssueIds,
  invalidFeedbackFields,
  sentenceForSpan,
  validateIssueSpans,
  type DocumentKind,
  type Feedback,
  type FeedbackOutput,
  type FrameworkId,
  type LevelRef,
  type ReasoningEffort,
  type RunFailure,
  type RunState,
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
import type { FeedbackProvider } from './provider'

export type { FeedbackProvider } from './provider'

/**
 * The main-process run engine (docs/design/llm-call-states.md:28-69).
 *
 * One user-initiated run per document. It is status-only while streaming,
 * settles exactly once, and never commits a partial, cancelled, or failed run.
 * The registry keeps the latest state per document for the app session, so a
 * run survives navigation and profile switches; nothing is written to disk
 * until the settle succeeds, and nothing is persisted across a restart.
 */
export interface FeedbackRunSnapshot {
  profileId: string
  documentId: string
  documentTitle: string
  documentKind: DocumentKind
  /** The immutable reviewed text. */
  text: string
  wordCount: number
  framework: FrameworkId
  level: LevelRef
  modelId: string
  /** The app-wide reasoning effort at run start; absent means provider default. */
  effort?: ReasoningEffort
  /** The key read at run start; redacted from any logged provider text. */
  apiKey: string | null
  /** The credential id at run start; a mid-run Settings save is not retargeted. */
  connectionId: string
  /** URL host only, for the call log. */
  endpointHost: string
  /** Used only to split network copy into local and remote. */
  baseUrl: string
  prompt: { system: string; prompt: string }
  provider: FeedbackProvider
}

export interface RunSettleInput {
  snapshot: FeedbackRunSnapshot
  feedback: Feedback
  elapsedMs: number
}

export interface RunSettleResult {
  documentVersionId: string
  /** The report's issue count, including issues already filed by an earlier run. */
  issueCount: number
  /** How many new `issue` events this run appended; corrections add none. */
  filedIssueCount: number
  replaced: boolean
}

export interface FeedbackRunControllerDeps {
  /** Reads the document, profile, connection record, and key at run start. */
  loadSnapshot(input: { profileId: string; documentId: string }): Promise<FeedbackRunSnapshot>
  settle(input: RunSettleInput): Promise<RunSettleResult>
  log(record: LogRecord): Promise<void>
  /** Success stamps; auth and model clear; other outcomes do nothing. */
  applyVerification(outcome: VerificationOutcome, snapshot: FeedbackRunSnapshot): Promise<void>
  onChanged(state: RunState): void
  timers?: RunTimers
  newRunId?: () => string
  newIssueId?: () => string
}

export interface RunIdentity {
  profileId: string
  documentId: string
}

export interface RunCancelRequest extends RunIdentity {
  runId: string
}

export interface FeedbackRunController {
  start(input: RunIdentity): Promise<RunState>
  cancel(input: RunCancelRequest): Promise<RunState>
  state(input: RunIdentity): RunState | null
  /** Resolves when the current run reaches a terminal state (or at once). */
  waitFor(input: RunIdentity): Promise<RunState | null>
}

interface ActiveRun {
  key: string
  state: RunState
  abort: AbortController
  startedAt: number
  terminal: boolean
  commitStarted: boolean
  resolveStarted: () => void
  started: Promise<void>
  waiters: Array<(state: RunState) => void>
  /** Present once the start-of-run snapshot has loaded. */
  snapshot: FeedbackRunSnapshot | null
  clock: RunTimerSet | null
}

function runKey(input: RunIdentity): string {
  return `${input.profileId}:${input.documentId}`
}

export type MappedFailure = import('../llm/failure').MappedFailure

function successRecord(snapshot: FeedbackRunSnapshot, elapsedMs: number): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'feedback',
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
  snapshot: FeedbackRunSnapshot,
  elapsedMs: number,
  mapped: MappedFailure
): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'feedback',
    failureKind: mapped.failure.kind,
    endpointHost: snapshot.endpointHost,
    model: snapshot.modelId,
    httpStatus: mapped.httpStatus,
    providerMessage: mapped.providerMessage,
    secrets: snapshot.apiKey ? [snapshot.apiKey] : [],
    elapsedMs
  }
}

export function createFeedbackRunController(
  deps: FeedbackRunControllerDeps
): FeedbackRunController {
  const timers = deps.timers ?? defaultRunTimers
  const newRunId = deps.newRunId ?? (() => randomUUID())
  const newIssueId = deps.newIssueId ?? (() => randomUUID())
  const runs = new Map<string, ActiveRun>()

  function elapsed(run: ActiveRun): number {
    return Math.max(0, Math.round(timers.now() - run.startedAt))
  }

  function publish(run: ActiveRun, patch: Partial<RunState>, finalElapsed?: number): RunState {
    const next: RunState = {
      ...run.state,
      ...patch,
      elapsedMs: finalElapsed ?? elapsed(run)
    }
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

  function finish(run: ActiveRun, patch: Partial<RunState>, finalElapsed?: number): RunState {
    run.terminal = true
    run.clock?.stop()
    const state = publish(run, patch, finalElapsed)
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
      issueCount: null,
      filedIssueCount: null,
      documentVersionId: null,
      slow: run.state.slow
    })

    if (!snapshot) return
    void deps.log(failureRecord(snapshot, elapsedMs, mapped)).catch(() => {})
    if (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model') {
      void deps.applyVerification(mapped.failure.kind, snapshot).catch(() => {})
    }
  }

  function timeout(run: ActiveRun, reason: RunTimeoutReason): void {
    // Once the model answered and the commit is writing, a late timer must not
    // turn a successful settle into a failure.
    if (run.terminal || run.commitStarted) return
    run.abort.abort()
    if (!run.snapshot) return
    const mapped: MappedFailure = {
      failure: { kind: 'timeout', timeoutReason: reason },
      httpStatus: null,
      providerMessage: `run timed out (${reason})`
    }
    const elapsedMs = elapsed(run)
    finish(run, {
      status: 'failed',
      failure: mapped.failure,
      issueCount: null,
      filedIssueCount: null,
      documentVersionId: null
    })
    void deps.log(failureRecord(run.snapshot, elapsedMs, mapped)).catch(() => {})
  }

  async function execute(run: ActiveRun, input: RunIdentity): Promise<void> {
    let snapshot: FeedbackRunSnapshot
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

    const streamPromise = (async () => {
      return snapshot.provider.stream({
        system: snapshot.prompt.system,
        prompt: snapshot.prompt.prompt,
        signal: run.abort.signal,
        onBytes: () => clock.bytes(),
        onPartial: (partial) => {
          if (run.terminal) return
          const issues = (partial as { issues?: unknown } | null)?.issues
          const count = Array.isArray(issues) ? issues.length : 0
          // A repaired partial can briefly shrink; the visible count never does.
          if (count > run.state.issuesReceived) {
            publish(run, { issuesReceived: count })
          }
        }
      })
    })()

    run.resolveStarted()
    let output: FeedbackOutput
    try {
      output = await streamPromise
    } catch (error) {
      if (!run.terminal) reportFailure(run, error)
      return
    }
    if (run.terminal) return
    // The response is complete: no timeout can apply to validation or commit.
    clock.stop()

    let feedback: Feedback
    try {
      const placeholders = invalidFeedbackFields(output)
      if (placeholders.length > 0) {
        throw new Error(`invalid-feedback-content:${placeholders.join(',')}`)
      }
      // The model names an exact quote and its occurrence; main owns offsets.
      const anchored = anchorFeedbackIssues(output.issues, snapshot.text)
      if (!anchored.ok) throw new Error(`invalid-issue-spans:${anchored.reason}`)

      const spans = validateIssueSpans(anchored.issues, snapshot.text)
      if (!spans.ok) throw new Error(`invalid-issue-spans:${spans.reason}`)
      // Each issue must sit inside one sentence, so the journal can snapshot
      // the sentence and the target span without a lossy re-anchor.
      for (const issue of anchored.issues) {
        const head = sentenceForSpan(snapshot.text, issue.start, issue.start + 1)
        const tail = sentenceForSpan(snapshot.text, issue.end - 1, issue.end)
        if (
          head.sentenceStart !== tail.sentenceStart ||
          head.sentenceEnd !== tail.sentenceEnd ||
          issue.start < head.sentenceStart ||
          issue.end > tail.sentenceEnd
        ) {
          throw new Error('invalid-issue-spans:sentence-boundary')
        }
      }
      feedback = assignIssueIds(
        attachFramework({ ...output, issues: anchored.issues }, snapshot.framework),
        newIssueId
      )
    } catch (error) {
      reportFailure(run, error)
      return
    }

    run.commitStarted = true
    const elapsedMs = elapsed(run)
    let settlement: RunSettleResult
    try {
      settlement = await deps.settle({ snapshot, feedback, elapsedMs })
    } catch (error) {
      run.commitStarted = false
      reportFailure(run, error)
      return
    }
    if (run.terminal) return

    finish(
      run,
      {
        status: settlement.issueCount === 0 ? 'settled-empty' : 'settled',
        failure: null,
        issueCount: settlement.issueCount,
        filedIssueCount: settlement.filedIssueCount,
        documentVersionId: settlement.documentVersionId
      },
      elapsedMs
    )
    void deps.applyVerification('success', snapshot).catch(() => {})
    void deps.log(successRecord(snapshot, elapsedMs)).catch(() => {})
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
          status: 'running',
          issuesReceived: 0,
          elapsedMs: 0,
          slow: false,
          failure: null,
          documentVersionId: null,
          issueCount: null,
          filedIssueCount: null
        },
        abort: new AbortController(),
        startedAt,
        terminal: false,
        commitStarted: false,
        resolveStarted,
        started,
        waiters: [],
        snapshot: null,
        clock: null
      }
      runs.set(key, run)
      deps.onChanged(run.state)
      void execute(run, input)
      await run.started
      return run.state
    },

    cancel(input) {
      const run = runs.get(runKey(input))
      if (!run) return Promise.reject(new Error('run-not-found'))
      if (run.terminal || run.commitStarted) return Promise.resolve(run.state)
      if (run.state.runId !== input.runId) return Promise.resolve(run.state)

      run.abort.abort()
      const elapsedMs = elapsed(run)
      finish(run, {
        status: 'cancelled',
        failure: null,
        issueCount: null,
        filedIssueCount: null,
        documentVersionId: null
      })
      if (run.snapshot) {
        void deps
          .log({
            ...successRecord(run.snapshot, elapsedMs),
            providerMessage: null
          })
          .catch(() => {})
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
