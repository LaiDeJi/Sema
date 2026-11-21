import { APICallError, JSONParseError, NoObjectGeneratedError } from 'ai'
import { randomUUID } from 'node:crypto'
import {
  RUN_HARD_CAP_MS,
  RUN_SLOW_MS,
  RUN_ZERO_BYTES_MS,
  attachFramework,
  assignIssueIds,
  isLocalOrigin,
  sentenceForSpan,
  validateIssueSpans,
  type DocumentKind,
  type Feedback,
  type FeedbackOutput,
  type FrameworkId,
  type LevelRef,
  type RunFailure,
  type RunState
} from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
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
export type VerificationOutcome = 'success' | 'auth' | 'model'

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
  issueCount: number
  replaced: boolean
}

export interface RunTimers {
  now(): number
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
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
  handles: Set<unknown>
  startedAt: number
  terminal: boolean
  commitStarted: boolean
  slowReported: boolean
  timedOut: boolean
  resolveStarted: () => void
  started: Promise<void>
  waiters: Array<(state: RunState) => void>
  /** Present once the start-of-run snapshot has loaded. */
  snapshot: FeedbackRunSnapshot | null
  zeroTimer: unknown
}

function runKey(input: RunIdentity): string {
  return `${input.profileId}:${input.documentId}`
}

const defaultTimers: RunTimers = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
}

interface MappedFailure {
  failure: RunFailure
  httpStatus: number | null
  providerMessage: string | null
}

export type { MappedFailure }

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT'
])

function networkCode(error: unknown): string | null {
  let current: unknown = error
  for (let depth = 0; current !== null && current !== undefined && depth < 6; depth += 1) {
    if (typeof current === 'object') {
      const code = (current as { code?: unknown }).code
      if (typeof code === 'string' && NETWORK_CODES.has(code)) return code
      current = (current as { cause?: unknown }).cause
    } else {
      break
    }
  }
  return null
}

function isFetchFailure(error: unknown): boolean {
  return error instanceof TypeError && /fetch failed|network/iu.test(error.message)
}

function retryAfterSeconds(headers: Record<string, string> | undefined): number | undefined {
  if (!headers) return undefined
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === 'retry-after')
  if (!entry) return undefined
  const seconds = Number.parseInt(entry[1], 10)
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined
}

/**
 * Seven kinds, reasons only. Raw provider text is returned separately for the
 * log; it is never part of `RunFailure`, so it cannot reach the renderer.
 * `baseUrl` is the only snapshot fact the mapping needs (local vs remote copy).
 */
export function mapRunFailure(error: unknown, context: { baseUrl: string }): MappedFailure {
  if (APICallError.isInstance(error)) {
    const status = error.statusCode
    // The adapter wraps transport failures (socket closed, DNS, TLS) in an
    // APICallError with no status. Those are network failures, not invalid
    // output, even though they share the class.
    if (
      status === undefined &&
      (networkCode(error) !== null ||
        isFetchFailure(error) ||
        /other side closed|terminated|socket|fetch failed/iu.test(error.message))
    ) {
      return {
        failure: {
          kind: 'network',
          scope: isLocalOrigin(context.baseUrl) ? 'local' : 'remote'
        },
        httpStatus: null,
        providerMessage: error.cause instanceof Error ? error.cause.message : error.message
      }
    }

    // The adapter's own message is often generic ("Failed to process
    // successful response"); its cause is the useful provider-side detail, and
    // both stay in the log only.
    const cause = error.cause instanceof Error ? error.cause.message : undefined
    const message =
      [cause, error.responseBody?.trim(), error.message].filter(Boolean).join(' | ') || 'http error'
    if (status === 401 || status === 403) {
      return {
        failure: { kind: 'auth', ...(status !== undefined ? { httpStatus: status } : {}) },
        httpStatus: status ?? null,
        providerMessage: message
      }
    }
    if (status === 404) {
      return {
        failure: { kind: 'model', httpStatus: status },
        httpStatus: status,
        providerMessage: message
      }
    }
    if (status === 429) {
      const wait = retryAfterSeconds(error.responseHeaders)
      return {
        failure: {
          kind: 'rate',
          httpStatus: 429,
          ...(wait !== undefined ? { retryAfterSeconds: wait } : {})
        },
        httpStatus: 429,
        providerMessage: message
      }
    }
    if (status !== undefined && status >= 500) {
      return {
        failure: { kind: 'server', httpStatus: status },
        httpStatus: status,
        providerMessage: message
      }
    }
    return {
      failure: { kind: 'invalid', ...(status !== undefined ? { httpStatus: status } : {}) },
      httpStatus: status ?? null,
      providerMessage: message
    }
  }

  if (networkCode(error) !== null || isFetchFailure(error)) {
    return {
      failure: {
        kind: 'network',
        scope: isLocalOrigin(context.baseUrl) ? 'local' : 'remote'
      },
      httpStatus: null,
      providerMessage: error instanceof Error ? error.message : String(error)
    }
  }

  // Invalid/truncated output: the raw generated text is the useful log detail
  // (capped and redacted by the writer), never a renderer state.
  if (NoObjectGeneratedError.isInstance(error) && error.text) {
    return { failure: { kind: 'invalid' }, httpStatus: null, providerMessage: error.text }
  }
  if (JSONParseError.isInstance(error)) {
    return { failure: { kind: 'invalid' }, httpStatus: null, providerMessage: error.text }
  }

  return {
    failure: { kind: 'invalid' },
    httpStatus: null,
    providerMessage: error instanceof Error ? error.message : String(error)
  }
}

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
  const timers = deps.timers ?? defaultTimers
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

  function finish(run: ActiveRun, patch: Partial<RunState>, finalElapsed?: number): RunState {
    run.terminal = true
    clearTimers(run)
    const state = publish(run, patch, finalElapsed)
    run.resolveStarted()
    for (const waiter of run.waiters.splice(0)) waiter(state)
    return state
  }

  function reportFailure(run: ActiveRun, error: unknown): void {
    const snapshot = run.snapshot
    const mapped = snapshot
      ? mapRunFailure(error, snapshot)
      : { failure: { kind: 'invalid' } as RunFailure, httpStatus: null, providerMessage: null }
    const elapsedMs = elapsed(run)
    finish(run, {
      status: 'failed',
      failure: mapped.failure,
      issueCount: null,
      documentVersionId: null,
      slow: run.state.slow
    })

    if (!snapshot) return
    void deps.log(failureRecord(snapshot, elapsedMs, mapped)).catch(() => {})
    if (mapped.failure.kind === 'auth' || mapped.failure.kind === 'model') {
      void deps.applyVerification(mapped.failure.kind, snapshot).catch(() => {})
    }
  }

  function timeout(run: ActiveRun): void {
    // Once the model answered and the commit is writing, a late timer must not
    // turn a successful settle into a failure.
    if (run.terminal || run.commitStarted) return
    run.timedOut = true
    run.abort.abort()
    if (!run.snapshot) return
    const mapped: MappedFailure = {
      failure: { kind: 'timeout' },
      httpStatus: null,
      providerMessage: 'run timed out'
    }
    const elapsedMs = elapsed(run)
    finish(run, {
      status: 'failed',
      failure: mapped.failure,
      issueCount: null,
      documentVersionId: null
    })
    void deps.log(failureRecord(run.snapshot, elapsedMs, mapped)).catch(() => {})
  }

  function armZeroBytesTimer(run: ActiveRun): void {
    if (run.terminal) return
    if (run.zeroTimer !== undefined) timers.clearTimeout(run.zeroTimer)
    run.zeroTimer = timers.setTimeout(() => {
      run.zeroTimer = undefined
      timeout(run)
    }, RUN_ZERO_BYTES_MS)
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

    arm(run, RUN_SLOW_MS, () => {
      if (run.terminal || run.slowReported) return
      run.slowReported = true
      publish(run, { slow: true })
    })
    armZeroBytesTimer(run)
    arm(run, RUN_HARD_CAP_MS, () => timeout(run))

    const streamPromise = (async () => {
      return snapshot.provider.stream({
        system: snapshot.prompt.system,
        prompt: snapshot.prompt.prompt,
        signal: run.abort.signal,
        onBytes: () => armZeroBytesTimer(run),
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
    clearTimers(run)

    let feedback: Feedback
    try {
      const spans = validateIssueSpans(output.issues, snapshot.text)
      if (!spans.ok) throw new Error(`invalid-issue-spans:${spans.reason}`)
      // Each issue must sit inside one sentence, so the journal can snapshot
      // the sentence and the target span without a lossy re-anchor.
      for (const issue of output.issues) {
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
      feedback = assignIssueIds(attachFramework(output, snapshot.framework), newIssueId)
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
          issueCount: null
        },
        abort: new AbortController(),
        handles: new Set(),
        startedAt,
        terminal: false,
        commitStarted: false,
        slowReported: false,
        timedOut: false,
        resolveStarted,
        started,
        waiters: [],
        snapshot: null,
        zeroTimer: undefined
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
