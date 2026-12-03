import { randomUUID } from 'node:crypto'
import {
  anchorFeedbackIssues,
  assessImprovement,
  attachFramework,
  assignIssueIds,
  countWritingUnits,
  droppedNoteEvidence,
  invalidFeedbackFields,
  invalidImprovementFields,
  MAX_DROPPED_NOTE_EVIDENCE,
  sentenceForSpan,
  validateIssueSpans,
  type DocumentKind,
  type Feedback,
  type FeedbackOutput,
  type FrameworkId,
  type ImprovementNoteEvidence,
  type ImprovementOutput,
  type Issue,
  type LevelRef,
  type ReasoningEffort,
  type ReviewKind,
  type ReviewMode,
  type RevisionFeedbackOutput,
  type RunFailure,
  type RunState,
  type RunTimeoutReason,
  type TargetUnit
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
  /** Correctness or improvement; absent legacy runs read as correctness. */
  mode?: ReviewMode
  /** Correctness revisions only: the report the new text is checked against. */
  prior?: {
    versionId: string
    text: string
    issues: readonly Issue[]
  }
  /** Improvement re-runs only: normalized learner guidance for this run. */
  reason?: string
  /** The immutable reviewed text. */
  text: string
  wordCount: number
  /** The document's counting class, for improvement unit checks. */
  unit: TargetUnit
  framework: FrameworkId
  level: LevelRef
  modelId: string
  /** The app-wide reasoning effort at run start; absent means provider default. */
  effort?: ReasoningEffort
  /** Safe prompt contract version; never prompt text. */
  promptVersion?: string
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

export interface CorrectnessSettleInput {
  mode: 'correctness'
  snapshot: FeedbackRunSnapshot
  feedback: Feedback
  resolvedIssues: Issue[]
  reviewKind: ReviewKind
  elapsedMs: number
}

export interface ImprovementSettleInput {
  mode: 'improvement'
  snapshot: FeedbackRunSnapshot
  improvement: ImprovementOutput
  /** The learner's guidance for this re-run; absent when there was none. */
  reason?: string
  /** Notes the guard dropped for invented quotes; absent means none. */
  notesWithheld?: number
  elapsedMs: number
}

export type RunSettleInput = CorrectnessSettleInput | ImprovementSettleInput

export interface RunSettleResult {
  documentVersionId: string
  /** The report's issue count; null for an improvement version. */
  issueCount: number | null
  /** How many new `issue` events this run appended; corrections add none. */
  filedIssueCount: number
  replaced: boolean
}

export interface FeedbackRunControllerDeps {
  /** Reads the document, profile, connection record, and key at run start. */
  loadSnapshot(input: RunStartInput): Promise<FeedbackRunSnapshot>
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

export interface RunStartInput extends RunIdentity {
  /** Explicit mode; absent means correctness. */
  mode?: ReviewMode
  /** Improvement only: optional learner guidance for a re-run. */
  reason?: string
}

export interface RunCancelRequest extends RunIdentity {
  runId: string
}

export interface SavedReport {
  documentVersionId: string
  issueCount: number
}

export interface FeedbackRunController {
  start(input: RunStartInput): Promise<RunState>
  /** Settles from a saved report without loading a provider or calling a model. */
  reuse(input: RunStartInput, saved: SavedReport): Promise<RunState>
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
  /** The provider's terminal reason, safe to log; null when it sent none. */
  finishReason: string | null
}

function runKey(input: RunIdentity): string {
  return `${input.profileId}:${input.documentId}`
}

export type MappedFailure = import('../llm/failure').MappedFailure

function runMetadata(
  snapshot: FeedbackRunSnapshot,
  run: ActiveRun | null,
  outputUnits?: number
): Pick<
  LogRecord,
  'feature' | 'mode' | 'promptVersion' | 'inputUnits' | 'outputUnits' | 'finishReason'
> {
  const mode = snapshot.mode ?? 'correctness'
  return {
    feature:
      mode === 'improvement' ? 'improvement' : snapshot.prior !== undefined ? 'revision' : 'review',
    mode,
    ...(snapshot.promptVersion !== undefined ? { promptVersion: snapshot.promptVersion } : {}),
    inputUnits: snapshot.wordCount,
    ...(outputUnits !== undefined ? { outputUnits } : {}),
    finishReason: run?.finishReason ?? null
  }
}

interface ImprovementLogMetadata {
  droppedNotes: number
  evidence: readonly ImprovementNoteEvidence[]
}

function successRecord(
  snapshot: FeedbackRunSnapshot,
  elapsedMs: number,
  run: ActiveRun | null = null,
  outputUnits?: number,
  improvement?: ImprovementLogMetadata
): LogRecord {
  return {
    profileId: snapshot.profileId,
    surface: 'feedback',
    failureKind: null,
    endpointHost: snapshot.endpointHost,
    model: snapshot.modelId,
    httpStatus: null,
    providerMessage: null,
    secrets: snapshot.apiKey ? [snapshot.apiKey] : [],
    elapsedMs,
    ...runMetadata(snapshot, run, outputUnits),
    ...(improvement !== undefined
      ? {
          droppedNotes: improvement.droppedNotes,
          ...(improvement.evidence.length > 0 ? { droppedNoteEvidence: improvement.evidence } : {})
        }
      : {})
  }
}

function failureRecord(
  snapshot: FeedbackRunSnapshot,
  elapsedMs: number,
  mapped: MappedFailure,
  run: ActiveRun | null = null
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
    elapsedMs,
    ...runMetadata(snapshot, run)
  }
}

/**
 * A revision's coverage check. Every prior issue must be accounted for: listed
 * as resolved, re-quoted under its prior id, inferred resolved when its exact
 * quote is gone, or — when the quote remains — reported again. The inference
 * keeps a model omission from failing an otherwise valid revision, while the
 * remaining-quote check still rejects a silently dropped open issue.
 */
function revisionIssues(
  output: RevisionFeedbackOutput,
  prior: NonNullable<FeedbackRunSnapshot['prior']>,
  text: string,
  newIssueId: () => string
): { issues: Issue[]; resolvedIssues: Issue[] } {
  const priorById = new Map(prior.issues.map((issue) => [issue.id, issue]))
  if (priorById.size !== prior.issues.length) throw new Error('invalid-revision-prior-duplicate')

  const resolved = new Set<string>()
  for (const id of output.resolvedIssueIds) {
    if (!priorById.has(id)) throw new Error('invalid-revision-unknown-issue')
    if (resolved.has(id)) throw new Error('invalid-revision-duplicate-issue')
    resolved.add(id)
  }

  const anchored = anchorFeedbackIssues(output.issues, text)
  if (!anchored.ok) throw new Error(`invalid-issue-spans:${anchored.reason}`)

  const handled = new Set(resolved)
  const issues = anchored.issues.map((issue, index) => {
    const explicit = output.issues[index]?.priorIssueId
    if (explicit !== undefined) {
      if (!priorById.has(explicit)) throw new Error('invalid-revision-unknown-issue')
      if (handled.has(explicit)) throw new Error('invalid-revision-duplicate-issue')
      handled.add(explicit)
      return { ...issue, id: explicit }
    }

    // A model that re-quotes the same words without the id still means the
    // same issue. Preserve its address instead of filing a duplicate.
    const matching = prior.issues.find(
      (priorIssue) => !handled.has(priorIssue.id) && priorIssue.quote === issue.quote
    )
    if (!matching) return { ...issue, id: newIssueId() }
    handled.add(matching.id)
    return { ...issue, id: matching.id }
  })

  for (const issue of prior.issues) {
    if (handled.has(issue.id)) continue
    // The quote no longer occurs anywhere, so the issue is resolved even when
    // the model forgot to list its id. A quote that still occurs must be
    // accounted for explicitly; silently dropping it stays invalid.
    if (!text.includes(issue.quote)) {
      resolved.add(issue.id)
      continue
    }
    throw new Error('invalid-revision-missing-prior-issue')
  }

  return {
    issues,
    resolvedIssues: prior.issues.filter((issue) => resolved.has(issue.id))
  }
}

function validationPipeline(
  issues: readonly Pick<Issue, 'start' | 'end' | 'quote'>[],
  text: string,
  requireSentence: (issue: Pick<Issue, 'start' | 'end'>) => void
): void {
  const spans = validateIssueSpans(issues, text)
  if (!spans.ok) throw new Error(`invalid-issue-spans:${spans.reason}`)
  for (const issue of issues) requireSentence(issue)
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

  function failurePatch(): Partial<RunState> {
    return {
      status: 'failed',
      issueCount: null,
      filedIssueCount: null,
      documentVersionId: null
    }
  }

  function reportFailure(run: ActiveRun, error: unknown): void {
    const snapshot = run.snapshot
    const mapped = snapshot
      ? mapProviderFailure(error, snapshot.baseUrl)
      : { failure: { kind: 'invalid' } as RunFailure, httpStatus: null, providerMessage: null }
    const elapsedMs = elapsed(run)
    finish(run, {
      ...failurePatch(),
      failure: mapped.failure,
      slow: run.state.slow
    })

    if (!snapshot) return
    void deps.log(failureRecord(snapshot, elapsedMs, mapped, run)).catch(() => {})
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
      ...failurePatch(),
      failure: mapped.failure
    })
    void deps.log(failureRecord(run.snapshot, elapsedMs, mapped, run)).catch(() => {})
  }

  function sentenceGuard(text: string): (issue: Pick<Issue, 'start' | 'end'>) => void {
    return (issue) => {
      // Each issue must sit inside one sentence, so the journal can snapshot
      // the sentence and the target span without a lossy re-anchor.
      const head = sentenceForSpan(text, issue.start, issue.start + 1)
      const tail = sentenceForSpan(text, issue.end - 1, issue.end)
      if (
        head.sentenceStart !== tail.sentenceStart ||
        head.sentenceEnd !== tail.sentenceEnd ||
        issue.start < head.sentenceStart ||
        issue.end > tail.sentenceEnd
      ) {
        throw new Error('invalid-issue-spans:sentence-boundary')
      }
    }
  }

  async function execute(run: ActiveRun, input: RunStartInput): Promise<void> {
    let snapshot: FeedbackRunSnapshot
    try {
      snapshot = await deps.loadSnapshot(input)
    } catch (error) {
      reportFailure(run, error)
      return
    }
    run.snapshot = snapshot
    if (run.terminal) return
    const mode = snapshot.mode ?? 'correctness'

    const clock = timerSet(run)
    clock.start()

    const streamPromise = (async () => {
      return snapshot.provider.stream({
        system: snapshot.prompt.system,
        prompt: snapshot.prompt.prompt,
        signal: run.abort.signal,
        onBytes: () => clock.bytes(),
        onFinishReason: (reason) => {
          run.finishReason = reason
        },
        onPartial: (partial) => {
          if (run.terminal || mode !== 'correctness') return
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
    let output: Awaited<ReturnType<FeedbackProvider['stream']>>
    try {
      output = await streamPromise
    } catch (error) {
      if (!run.terminal) reportFailure(run, error)
      return
    }
    if (run.terminal) return
    // The response is complete: no timeout can apply to validation or commit.
    clock.stop()

    if (mode === 'improvement') {
      await commitImprovement(run, snapshot, output as ImprovementOutput)
      return
    }

    await commitCorrectness(run, snapshot, output)
  }

  async function commitImprovement(
    run: ActiveRun,
    snapshot: FeedbackRunSnapshot,
    output: ImprovementOutput
  ): Promise<void> {
    let outputUnits: number
    let improvement: ImprovementOutput
    let droppedNotes: number
    let evidence: ImprovementNoteEvidence[]
    try {
      const invalid = invalidImprovementFields({
        text: output.improvedText,
        notesL1: output.notesL1
      })
      if (invalid.length > 0) {
        throw new Error(`invalid-improvement-content:${invalid.join(',')}`)
      }
      const completeness = assessImprovement({
        sourceText: snapshot.text,
        improvedText: output.improvedText,
        notesL1: output.notesL1,
        unit: snapshot.unit
      })
      if (!completeness.complete) {
        throw new Error(`invalid-improvement-content:${completeness.reasons.join(',')}`)
      }
      const droppedIndices = new Set(completeness.droppedNotes.map((note) => note.index))
      improvement = {
        improvedText: output.improvedText,
        notesL1: output.notesL1.filter((_, index) => !droppedIndices.has(index))
      }
      droppedNotes = completeness.droppedNotes.length
      evidence = completeness.droppedNotes
        .slice(0, MAX_DROPPED_NOTE_EVIDENCE)
        .map((note) =>
          droppedNoteEvidence(
            note.index,
            output.notesL1[note.index]!,
            snapshot.text,
            output.improvedText
          )
        )
        .filter((entry): entry is ImprovementNoteEvidence => entry !== null)
      outputUnits = countWritingUnits(output.improvedText, snapshot.unit)
    } catch (error) {
      reportFailure(run, error)
      return
    }

    run.commitStarted = true
    const elapsedMs = elapsed(run)
    let settlement: RunSettleResult
    try {
      settlement = await deps.settle({
        mode: 'improvement',
        snapshot,
        improvement,
        ...(snapshot.reason !== undefined ? { reason: snapshot.reason } : {}),
        ...(droppedNotes > 0 ? { notesWithheld: droppedNotes } : {}),
        elapsedMs
      })
    } catch (error) {
      run.commitStarted = false
      reportFailure(run, error)
      return
    }
    if (run.terminal) return

    finish(
      run,
      {
        status: 'settled',
        failure: null,
        issueCount: null,
        filedIssueCount: 0,
        documentVersionId: settlement.documentVersionId
      },
      elapsedMs
    )
    void deps.applyVerification('success', snapshot).catch(() => {})
    void deps
      .log(successRecord(snapshot, elapsedMs, run, outputUnits, { droppedNotes, evidence }))
      .catch(() => {})
  }

  async function commitCorrectness(
    run: ActiveRun,
    snapshot: FeedbackRunSnapshot,
    raw: Awaited<ReturnType<FeedbackProvider['stream']>>
  ): Promise<void> {
    let feedback: Feedback
    let resolvedIssues: Issue[] = []
    let reviewKind: ReviewKind = 'full'
    try {
      const output = raw as FeedbackOutput | RevisionFeedbackOutput
      const placeholders = invalidFeedbackFields(output)
      if (placeholders.length > 0) {
        throw new Error(`invalid-feedback-content:${placeholders.join(',')}`)
      }

      if (snapshot.prior) {
        // The revision provider guarantees this field; a full provider cannot
        // silently stand in for a revision check.
        if (!('resolvedIssueIds' in output)) throw new Error('invalid-revision-output')
        const revision = revisionIssues(output, snapshot.prior, snapshot.text, newIssueId)
        validationPipeline(revision.issues, snapshot.text, sentenceGuard(snapshot.text))
        const attached = attachFramework({ ...output, issues: revision.issues }, snapshot.framework)
        feedback = { ...attached, issues: revision.issues }
        resolvedIssues = revision.resolvedIssues
        reviewKind = 'revision'
      } else {
        // The model names an exact quote and its occurrence; main owns offsets.
        const anchored = anchorFeedbackIssues(output.issues, snapshot.text)
        if (!anchored.ok) throw new Error(`invalid-issue-spans:${anchored.reason}`)
        validationPipeline(anchored.issues, snapshot.text, sentenceGuard(snapshot.text))
        feedback = assignIssueIds(
          attachFramework({ ...output, issues: anchored.issues }, snapshot.framework),
          newIssueId
        )
      }
    } catch (error) {
      reportFailure(run, error)
      return
    }

    run.commitStarted = true
    const elapsedMs = elapsed(run)
    let settlement: RunSettleResult
    try {
      settlement = await deps.settle({
        mode: 'correctness',
        snapshot,
        feedback,
        resolvedIssues,
        reviewKind,
        elapsedMs
      })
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
    void deps.log(successRecord(snapshot, elapsedMs, run)).catch(() => {})
  }

  function makeRun(input: RunStartInput): ActiveRun {
    const startedAt = timers.now()
    let resolveStarted!: () => void
    const started = new Promise<void>((resolve) => {
      resolveStarted = resolve
    })
    const mode = input.mode ?? 'correctness'
    return {
      key: runKey(input),
      state: {
        runId: newRunId(),
        profileId: input.profileId,
        documentId: input.documentId,
        mode,
        reused: false,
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
      clock: null,
      finishReason: null
    }
  }

  return {
    async start(input) {
      const key = runKey(input)
      const existing = runs.get(key)
      if (existing && !existing.terminal) return existing.state

      const run = makeRun(input)
      runs.set(key, run)
      deps.onChanged(run.state)
      void execute(run, input)
      await run.started
      return run.state
    },

    reuse(input, saved) {
      const key = runKey(input)
      const existing = runs.get(key)
      if (existing && !existing.terminal) return Promise.resolve(existing.state)

      const run = makeRun(input)
      runs.set(key, run)
      finish(
        run,
        {
          status: saved.issueCount === 0 ? 'settled-empty' : 'settled',
          reused: true,
          failure: null,
          issueCount: saved.issueCount,
          filedIssueCount: 0,
          documentVersionId: saved.documentVersionId
        },
        0
      )
      return Promise.resolve(run.state)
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
            ...successRecord(run.snapshot, elapsedMs, run),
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
