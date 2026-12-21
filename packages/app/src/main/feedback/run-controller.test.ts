import { APICallError, NoObjectGeneratedError } from 'ai'
import { describe, expect, it } from 'vitest'
import type {
  Feedback,
  FeedbackOutput,
  Issue,
  ImprovementOutput,
  ReviewKind,
  RunState
} from '@sema/shared'
import { mapProviderFailure } from '../llm/failure'
import type { RunTimers } from '../llm/run-timers'
import type { VerificationOutcome } from '../llm/verification'
import type { LogRecord } from '../logging/log-writer'
import { createFeedbackProvider, createImprovementProvider, type StudioRunOutput } from './provider'
import {
  createFeedbackRunController,
  type FeedbackProvider,
  type FeedbackRunSnapshot
} from './run-controller'

const text = 'Last weekend I go to a coffee shop.'

const snapshot: FeedbackRunSnapshot = {
  profileId: 'p1',
  documentId: 'd1',
  documentTitle: 'A Late Latte',
  documentKind: 'free',
  text,
  wordCount: 7,
  unit: 'word',
  framework: 'cefr',
  level: { framework: 'cefr', level: 'B1' },
  modelId: 'deepseek-chat',
  apiKey: null,
  connectionId: 'cred-1',
  endpointHost: 'api.example.com',
  baseUrl: 'https://api.example.com',
  prompt: { system: 'system', prompt: 'prompt' },
  promptVersion: 'test-version',
  provider: null as unknown as FeedbackProvider
}

const output: FeedbackOutput = {
  issues: [
    {
      quote: 'go',
      occurrence: 1,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
  ],
  summaryL1: '整体清楚。',
  estimatedLevel: 'B1'
}

const emptyOutput: FeedbackOutput = {
  issues: [],
  summaryL1: '没有发现问题。',
  estimatedLevel: 'B1'
}

interface ControlledProvider {
  provider: FeedbackProvider
  input(): Parameters<FeedbackProvider['stream']>[0]
  bytes(): void
  partial(value: unknown): void
  resolve(value: StudioRunOutput): void
  reject(error: unknown): void
  calls: number
}

function controlledProvider(): ControlledProvider {
  let input: Parameters<FeedbackProvider['stream']>[0] | null = null
  let resolve!: (value: StudioRunOutput) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<StudioRunOutput>((res, rej) => {
    resolve = res
    reject = rej
  })
  const control: ControlledProvider = {
    provider: {
      stream: (next) => {
        input = next
        control.calls += 1
        return promise
      }
    },
    input: () => {
      if (!input) throw new Error('provider not called yet')
      return input
    },
    bytes: () => input?.onBytes(),
    partial: (value) => input?.onPartial?.(value),
    resolve,
    reject,
    calls: 0
  }
  return control
}

function iterate<T>(items: readonly T[]): AsyncIterable<T> {
  return {
    [Symbol.asyncIterator]: () => {
      let index = 0
      return {
        next: () =>
          Promise.resolve(
            index < items.length
              ? { value: items[index++]!, done: false as const }
              : { value: undefined, done: true as const }
          )
      }
    }
  }
}

function fakeClock() {
  let time = 0
  let nextId = 1
  const timers = new Map<number, { at: number; run: () => void }>()
  const timersApi: RunTimers = {
    now: () => time,
    setTimeout: (run, ms) => {
      const id = nextId++
      timers.set(id, { at: time + ms, run })
      return id
    },
    clearTimeout: (handle) => {
      timers.delete(handle as number)
    }
  }
  return {
    timers: timersApi,
    advance(ms: number) {
      const target = time + ms
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((left, right) => left[1].at - right[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        time = due[1].at
        due[1].run()
      }
      time = target
    }
  }
}

interface Harness {
  controller: ReturnType<typeof createFeedbackRunController>
  clock: ReturnType<typeof fakeClock>
  control: ControlledProvider
  states: RunState[]
  logs: LogRecord[]
  settled: Array<{
    feedback: Feedback
    resolvedIssues: Issue[]
    reviewKind: ReviewKind
    elapsedMs: number
  }>
  settledImprovements: Array<{
    improvement: ImprovementOutput
    notesWithheld?: number
    elapsedMs: number
  }>
  verifications: VerificationOutcome[]
}

function harness(
  overrides: {
    provider?: ControlledProvider
    /** A real provider stack, when the test needs the model-facing schema. */
    modelProvider?: FeedbackProvider
    snapshot?: Partial<FeedbackRunSnapshot>
    settle?: () => Promise<{
      documentVersionId: string
      issueCount: number
      filedIssueCount: number
      replaced: boolean
    }>
  } = {}
): Harness {
  const clock = fakeClock()
  const control = overrides.provider ?? controlledProvider()
  const states: RunState[] = []
  const logs: LogRecord[] = []
  const settled: Harness['settled'] = []
  const settledImprovements: Harness['settledImprovements'] = []
  const verifications: VerificationOutcome[] = []
  let issueCounter = 0
  let runCounter = 0

  const controller = createFeedbackRunController({
    timers: clock.timers,
    newRunId: () => `run-${++runCounter}`,
    newIssueId: () => `issue-${++issueCounter}`,
    loadSnapshot: () =>
      Promise.resolve({
        ...snapshot,
        ...overrides.snapshot,
        provider: overrides.modelProvider ?? control.provider
      }),
    settle: (input) => {
      if (input.mode === 'improvement') {
        settledImprovements.push({
          improvement: input.improvement,
          ...(input.notesWithheld !== undefined ? { notesWithheld: input.notesWithheld } : {}),
          elapsedMs: input.elapsedMs
        })
        return Promise.resolve({
          documentVersionId: 'v1',
          issueCount: null,
          filedIssueCount: 0,
          replaced: false
        })
      }
      settled.push({
        feedback: input.feedback,
        resolvedIssues: input.resolvedIssues,
        reviewKind: input.reviewKind,
        elapsedMs: input.elapsedMs
      })
      return Promise.resolve(
        overrides.settle?.() ?? {
          documentVersionId: 'v1',
          issueCount: input.feedback.issues.length,
          filedIssueCount: input.feedback.issues.length,
          replaced: false
        }
      )
    },
    log: (record) => {
      logs.push(record)
      return Promise.resolve()
    },
    applyVerification: (outcome) => {
      verifications.push(outcome)
      return Promise.resolve()
    },
    onChanged: (state) => {
      states.push(state)
    }
  })

  return { controller, clock, control, states, logs, settled, settledImprovements, verifications }
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function current(h: Harness): RunState {
  const state = h.controller.state({ profileId: 'p1', documentId: 'd1' })
  if (!state) throw new Error('no run state')
  return state
}

describe('feedback run success', () => {
  it('starts running, streams a count only, and settles once', async () => {
    const h = harness()
    const started = await h.controller.start({ profileId: 'p1', documentId: 'd1' })

    expect(started).toMatchObject({
      runId: 'run-1',
      status: 'running',
      issuesReceived: 0,
      failure: null,
      documentVersionId: null
    })
    expect(h.control.input().prompt).toBe('prompt')

    h.control.partial({ issues: [{ quote: 'a' }, { quote: 'b' }] })
    expect(current(h).issuesReceived).toBe(2)

    h.control.resolve(output)
    const settled = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    expect(settled).toMatchObject({
      status: 'settled',
      issuesReceived: 2,
      issueCount: 1,
      filedIssueCount: 1,
      documentVersionId: 'v1',
      failure: null
    })
    expect(h.settled).toHaveLength(1)
    expect(h.settled[0]?.feedback.estimatedLevel).toEqual({ framework: 'cefr', level: 'B1' })
    expect(h.settled[0]?.feedback.issues[0]?.id).toBe('issue-1')
    expect(h.verifications).toEqual(['success'])
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({
      profileId: 'p1',
      surface: 'feedback',
      failureKind: null,
      endpointHost: 'api.example.com',
      model: 'deepseek-chat',
      elapsedMs: 0
    })
  })

  it('anchors model quotes and occurrences before storing the report', async () => {
    const modelOutput = {
      issues: [
        {
          quote: 'go',
          occurrence: 1,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '上周末的事用过去时。'
        }
      ],
      summaryL1: '整体清楚。',
      estimatedLevel: 'B1'
    }
    const provider = createFeedbackProvider(
      {
        name: 'Mock',
        baseUrl: 'https://api.example.com/v1',
        resolvedBaseUrl: null,
        modelId: 'mock-model',
        apiKey: null
      },
      {
        streamObject: () => ({
          fullStream: iterate([
            { type: 'text-delta', textDelta: JSON.stringify(modelOutput) },
            { type: 'object', object: modelOutput },
            { type: 'finish' }
          ]),
          object: Promise.resolve(modelOutput)
        })
      }
    )
    const h = harness({ modelProvider: provider })

    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    const settled = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    expect(settled?.status).toBe('settled')
    expect(h.settled[0]?.feedback.issues[0]).toEqual({
      id: 'issue-1',
      quote: 'go',
      start: 15,
      end: 17,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    })
  })

  it('treats zero issues as a successful empty settle', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve(emptyOutput)

    const settled = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(settled).toMatchObject({ status: 'settled-empty', issueCount: 0, filedIssueCount: 0 })
    expect(h.settled).toHaveLength(1)
    expect(h.verifications).toEqual(['success'])
  })

  it('keeps the report count separate from what an unchanged re-run filed', async () => {
    const h = harness({
      settle: () =>
        Promise.resolve({
          documentVersionId: 'v1',
          issueCount: 1,
          filedIssueCount: 0,
          replaced: true
        })
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve(output)

    const settled = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(settled).toMatchObject({
      status: 'settled',
      issueCount: 1,
      filedIssueCount: 0,
      documentVersionId: 'v1'
    })
  })

  it('never lets the live count go backwards', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.partial({ issues: [{ quote: 'a' }, { quote: 'b' }] })
    h.control.partial({ issues: [{ quote: 'a' }] })
    expect(current(h).issuesReceived).toBe(2)
  })

  it('returns the live run unchanged when start is called twice', async () => {
    const h = harness()
    const first = await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    const second = await h.controller.start({ profileId: 'p1', documentId: 'd1' })

    expect(second.runId).toBe(first.runId)
    expect(h.control.calls).toBe(1)
  })

  it('starts a new run after the previous one settled', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve(emptyOutput)
    await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    const next = await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    expect(next.status).toBe('running')
    expect(next.runId).toBe('run-2')
  })
})

describe('cancel', () => {
  it('aborts, discards partials, commits nothing, and reads cancelled', async () => {
    const h = harness()
    const started = await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.partial({ issues: [{ quote: 'a' }] })

    const cancelled = await h.controller.cancel({
      profileId: 'p1',
      documentId: 'd1',
      runId: started.runId
    })

    expect(cancelled.status).toBe('cancelled')
    expect(h.control.input().signal.aborted).toBe(true)
    expect(h.settled).toEqual([])

    h.control.resolve(output)
    await flush()
    expect(current(h).status).toBe('cancelled')
    expect(h.settled).toEqual([])
  })

  it('is a no-op after a settle', async () => {
    const h = harness()
    const started = await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve(output)
    await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    const result = await h.controller.cancel({
      profileId: 'p1',
      documentId: 'd1',
      runId: started.runId
    })
    expect(result.status).toBe('settled')
    expect(current(h).status).toBe('settled')
  })

  it('ignores a run id that does not match the live run', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    const result = await h.controller.cancel({
      profileId: 'p1',
      documentId: 'd1',
      runId: 'someone-else'
    })
    expect(result.status).toBe('running')
    expect(h.control.input().signal.aborted).toBe(false)
  })

  it('cancels before the provider starts if the snapshot is still loading', async () => {
    const clock = fakeClock()
    const states: RunState[] = []
    let resolveSnapshot!: (value: FeedbackRunSnapshot) => void
    const control = controlledProvider()
    const controller = createFeedbackRunController({
      timers: clock.timers,
      newRunId: () => 'run-1',
      newIssueId: () => 'issue-1',
      loadSnapshot: () =>
        new Promise((resolve) => {
          resolveSnapshot = resolve
        }),
      settle: () =>
        Promise.resolve({
          documentVersionId: 'v1',
          issueCount: 0,
          filedIssueCount: 0,
          replaced: false
        }),
      log: async () => {},
      applyVerification: async () => {},
      onChanged: (state) => states.push(state)
    })

    const started = controller.start({ profileId: 'p1', documentId: 'd1' })
    await flush()
    const live = controller.state({ profileId: 'p1', documentId: 'd1' })
    expect(live?.status).toBe('running')

    await controller.cancel({ profileId: 'p1', documentId: 'd1', runId: 'run-1' })
    resolveSnapshot({ ...snapshot, provider: control.provider })
    await started

    expect(controller.state({ profileId: 'p1', documentId: 'd1' })?.status).toBe('cancelled')
    expect(control.calls).toBe(0)
  })
})

describe('failure mapping', () => {
  function apiError(status: number, headers?: Record<string, string>): APICallError {
    return new APICallError({
      message: 'provider said no',
      url: 'https://api.example.com/chat/completions',
      requestBodyValues: {},
      statusCode: status,
      responseHeaders: headers,
      responseBody: 'raw body with sk-secret'
    })
  }

  it('maps HTTP statuses to the eight kinds', () => {
    expect(mapProviderFailure(apiError(401), snapshot.baseUrl).failure).toEqual({
      kind: 'auth',
      httpStatus: 401
    })
    expect(mapProviderFailure(apiError(403), snapshot.baseUrl).failure.kind).toBe('auth')
    expect(mapProviderFailure(apiError(404), snapshot.baseUrl).failure.kind).toBe('model')
    expect(mapProviderFailure(apiError(500), snapshot.baseUrl).failure.kind).toBe('server')
    expect(mapProviderFailure(apiError(503), snapshot.baseUrl).failure.kind).toBe('server')
    expect(mapProviderFailure(apiError(400), snapshot.baseUrl).failure).toEqual({
      kind: 'rejected',
      httpStatus: 400
    })
    expect(mapProviderFailure(apiError(409), snapshot.baseUrl).failure.kind).toBe('rejected')
    expect(mapProviderFailure(apiError(422), snapshot.baseUrl).failure.kind).toBe('rejected')
  })

  it('keeps endpoint rejections out of the invalid-output kind', () => {
    const mapped = mapProviderFailure(apiError(400), snapshot.baseUrl)
    expect(mapped.httpStatus).toBe(400)
    // The provider's own text still goes to the log, never to the renderer.
    expect(mapped.providerMessage).toContain('raw body with sk-secret')
    expect(JSON.stringify(mapped.failure)).not.toContain('sk-secret')
  })

  it('reads Retry-After into the rate failure', () => {
    expect(
      mapProviderFailure(apiError(429, { 'retry-after': '30' }), snapshot.baseUrl).failure
    ).toEqual({
      kind: 'rate',
      httpStatus: 429,
      retryAfterSeconds: 30
    })
  })

  it('splits network failures into local and remote copy', () => {
    const network = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'ECONNREFUSED' }
    })
    expect(mapProviderFailure(network, snapshot.baseUrl).failure).toEqual({
      kind: 'network',
      scope: 'remote'
    })
    expect(mapProviderFailure(network, 'http://127.0.0.1:11434').failure).toEqual({
      kind: 'network',
      scope: 'local'
    })
  })

  it('maps a transport failure wrapped as an APICallError with no status to network', () => {
    const wrapped = new APICallError({
      message: 'Cannot connect to API: other side closed',
      url: 'https://api.example.com/v1/chat/completions',
      requestBodyValues: {},
      cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' })
    })
    expect(mapProviderFailure(wrapped, 'http://127.0.0.1:11434').failure).toEqual({
      kind: 'network',
      scope: 'local'
    })
    expect(mapProviderFailure(wrapped, snapshot.baseUrl).failure).toEqual({
      kind: 'network',
      scope: 'remote'
    })
  })

  it('maps structured-output failures to invalid', () => {
    const failure = new NoObjectGeneratedError({
      message: 'No object generated',
      response: { id: 'r', timestamp: new Date(), modelId: 'm' },
      usage: {
        inputTokens: 0,
        inputTokenDetails: { noCacheTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        outputTokens: 0,
        outputTokenDetails: { textTokens: 0, reasoningTokens: 0 },
        totalTokens: 0
      },
      finishReason: 'stop'
    })
    expect(mapProviderFailure(failure, snapshot.baseUrl).failure.kind).toBe('invalid')
    expect(mapProviderFailure(new Error('odd'), snapshot.baseUrl).failure.kind).toBe('invalid')
  })

  it('keeps the raw provider text for the log only', () => {
    const mapped = mapProviderFailure(apiError(500), snapshot.baseUrl)
    expect(mapped.providerMessage).toContain('raw body')
    expect(mapped.failure).not.toHaveProperty('providerMessage')
  })

  it('logs the raw generated text when the object was invalid or truncated', () => {
    const noObject = new NoObjectGeneratedError({
      message: 'No object generated',
      response: { id: 'r', timestamp: new Date(), modelId: 'm' },
      usage: {
        inputTokens: 0,
        inputTokenDetails: { noCacheTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        outputTokens: 0,
        outputTokenDetails: { textTokens: 0, reasoningTokens: 0 },
        totalTokens: 0
      },
      finishReason: 'stop',
      text: '{"issues":[{"quote":"go"'
    })
    expect(mapProviderFailure(noObject, snapshot.baseUrl).providerMessage).toContain('"quote":"go"')
  })

  it('tags logged failures with the run key for exact redaction', async () => {
    const h = harness({ snapshot: { apiKey: 'custom-key-abc' } })
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.reject(apiError(500))
    await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(h.logs[0]?.secrets).toEqual(['custom-key-abc'])
  })

  it('fails a missing quote or an out-of-range occurrence as invalid', async () => {
    for (const issues of [
      [{ ...output.issues[0]!, quote: 'nope' }],
      [{ ...output.issues[0]!, occurrence: 2 }]
    ]) {
      const h = harness()
      await h.controller.start({ profileId: 'p1', documentId: 'd1' })
      h.control.resolve({ ...output, issues })
      const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
      expect(state?.status).toBe('failed')
      expect(state?.failure?.kind).toBe('invalid')
      expect(h.settled).toEqual([])
    }
  })

  it('fails when the model echoes a language label instead of prose', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve({
      ...output,
      summaryL1: '简体中文',
      issues: [{ ...output.issues[0]!, explanationL1: '简体中文' }]
    })
    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    expect(state?.status).toBe('failed')
    expect(state?.failure?.kind).toBe('invalid')
    expect(state?.documentVersionId).toBeNull()
    expect(h.settled).toEqual([])
    expect(h.logs[0]?.providerMessage).toContain('invalid-feedback-content')
  })

  it('fails schema-valid placeholder prose before settle and names every field', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve({
      ...output,
      summaryL1: 'test',
      issues: [
        { ...output.issues[0]!, explanationL1: '请确认字段名' },
        {
          ...output.issues[0]!,
          quote: 'weekend',
          category: '用词',
          explanationL1: 'x'
        }
      ]
    })
    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    expect(state?.status).toBe('failed')
    expect(state?.failure?.kind).toBe('invalid')
    expect(state?.documentVersionId).toBeNull()
    // The invalid gate runs before settle, so no version is persisted.
    expect(h.settled).toEqual([])
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]?.failureKind).toBe('invalid')
    expect(h.logs[0]?.providerMessage).toBe(
      'invalid-feedback-content:summaryL1,issues.0.explanationL1,issues.1.explanationL1'
    )
  })

  it('fails an issue that crosses a sentence boundary as invalid', async () => {
    const h = harness({
      snapshot: { text: 'I go. Then I stay.', wordCount: 5 }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve({
      issues: [{ ...output.issues[0]!, quote: 'go. Then' }],
      summaryL1: '整体清楚。',
      estimatedLevel: 'B1'
    })
    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.failure?.kind).toBe('invalid')
    expect(h.settled).toEqual([])
  })

  it('fails an estimate from another framework as invalid', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve({ ...output, estimatedLevel: 'N3' })
    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.failure?.kind).toBe('invalid')
    expect(h.settled).toEqual([])
    expect(h.verifications).toEqual([])
  })

  it('maps a thrown provider error and logs it once', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.reject(apiError(401))
    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    expect(state).toMatchObject({
      status: 'failed',
      failure: { kind: 'auth', httpStatus: 401 }
    })
    expect(h.verifications).toEqual(['auth'])
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]?.failureKind).toBe('auth')
    expect(h.logs[0]?.httpStatus).toBe(401)
  })

  it('clears verification on a model failure and leaves it on a server failure', async () => {
    const auth = harness()
    await auth.controller.start({ profileId: 'p1', documentId: 'd1' })
    auth.control.reject(apiError(404))
    await auth.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(auth.verifications).toEqual(['model'])

    const server = harness()
    await server.controller.start({ profileId: 'p1', documentId: 'd1' })
    server.control.reject(apiError(500))
    await server.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(server.verifications).toEqual([])
  })

  it('turns a settle write failure into an invalid failure, not a report', async () => {
    const h = harness({
      settle: () => Promise.reject(new Error('ENOSPC'))
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve(output)
    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    expect(state?.status).toBe('failed')
    expect(state?.failure?.kind).toBe('invalid')
    expect(state?.documentVersionId).toBeNull()
  })
})

describe('timeouts and slow flag', () => {
  it('flags a slow run at 20 seconds without failing it', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.clock.advance(20_000)
    expect(current(h).slow).toBe(true)
    expect(current(h).status).toBe('running')
  })

  it('fails with timeout after 45 s of zero bytes and aborts the request', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.clock.advance(45_000)
    await flush()

    const state = current(h)
    expect(state).toMatchObject({
      status: 'failed',
      failure: { kind: 'timeout', timeoutReason: 'zero-bytes' }
    })
    expect(h.control.input().signal.aborted).toBe(true)
    expect(h.settled).toEqual([])
    expect(h.logs[0]?.failureKind).toBe('timeout')
    expect(h.verifications).toEqual([])
  })

  it('resets the zero-bytes clock when a chunk arrives', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.clock.advance(40_000)
    h.control.bytes()
    h.clock.advance(40_000)
    await flush()
    expect(current(h).status).toBe('running')
    h.clock.advance(5_000)
    await flush()
    expect(current(h).failure?.kind).toBe('timeout')
  })

  it('fails at the 120 s hard cap even while bytes keep arriving', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    for (let second = 0; second < 120; second += 10) {
      h.clock.advance(10_000)
      h.control.bytes()
    }
    await flush()
    expect(current(h).status).toBe('failed')
    expect(current(h).failure).toMatchObject({ kind: 'timeout', timeoutReason: 'hard-cap' })
  })

  it('does not fail after settle when a timer would have fired', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve(emptyOutput)
    await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    h.clock.advance(200_000)
    expect(current(h).status).toBe('settled-empty')
  })
})

describe('state retention', () => {
  it('keeps run state per document and profile for the app session', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.resolve(emptyOutput)
    await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    expect(h.controller.state({ profileId: 'p1', documentId: 'd1' })?.status).toBe('settled-empty')
    expect(h.controller.state({ profileId: 'p1', documentId: 'd2' })).toBeNull()
    expect(h.controller.state({ profileId: 'p2', documentId: 'd1' })).toBeNull()
  })

  it('broadcasts each transition with the run id', async () => {
    const h = harness()
    await h.controller.start({ profileId: 'p1', documentId: 'd1' })
    h.control.partial({ issues: [{ quote: 'a' }] })
    h.control.resolve(emptyOutput)
    await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })

    expect(h.states.map((state) => state.status)).toEqual(['running', 'running', 'settled-empty'])
    expect(new Set(h.states.map((state) => state.runId))).toEqual(new Set(['run-1']))
  })
})

describe('saved correctness report reuse', () => {
  it('settles from the saved version without calling the provider', async () => {
    const h = harness()
    const state = await h.controller.reuse(
      { profileId: 'p1', documentId: 'd1', mode: 'correctness' },
      { documentVersionId: 'v9', issueCount: 0 }
    )

    expect(state).toMatchObject({
      status: 'settled-empty',
      reused: true,
      issueCount: 0,
      filedIssueCount: 0,
      documentVersionId: 'v9'
    })
    expect(h.control.calls).toBe(0)
    expect(h.logs).toEqual([])
  })
})

describe('correctness revision check', () => {
  const priorIssue = {
    id: 'i1',
    quote: 'go',
    start: 15,
    end: 17,
    category: '时态',
    suggestedFix: 'went',
    explanationL1: '上周末的事用过去时。'
  }

  it('keeps a remaining prior issue id and records no resolutions', async () => {
    const h = harness({
      snapshot: { prior: { versionId: 'v1', text, issues: [priorIssue] } }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'correctness' })
    h.control.resolve({
      issues: [
        {
          quote: 'go',
          occurrence: 1,
          priorIssueId: 'i1',
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '上周末的事用过去时。'
        }
      ],
      resolvedIssueIds: [],
      summaryL1: '还有一处。',
      estimatedLevel: 'B1'
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state).toMatchObject({ status: 'settled', issueCount: 1 })
    expect(h.settled[0]?.reviewKind).toBe('revision')
    expect(h.settled[0]?.resolvedIssues).toEqual([])
    expect(h.settled[0]?.feedback.issues[0]?.id).toBe('i1')
  })

  it('resolves the prior issue and keeps a real new error open', async () => {
    const revised = 'Last weekend I went to a coffee shop and see a friend.'
    const h = harness({
      snapshot: {
        text: revised,
        wordCount: 10,
        prior: { versionId: 'v1', text, issues: [priorIssue] }
      }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'correctness' })
    h.control.resolve({
      issues: [
        {
          quote: 'see',
          occurrence: 1,
          category: '时态',
          suggestedFix: 'saw',
          explanationL1: '这里的动作也发生在过去。'
        }
      ],
      resolvedIssueIds: ['i1'],
      summaryL1: '上次的问题已改，但还有一处新的时态错误。',
      estimatedLevel: 'B1'
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state).toMatchObject({ status: 'settled', issueCount: 1 })
    expect(h.settled[0]?.resolvedIssues.map((issue) => issue.id)).toEqual(['i1'])
    expect(h.settled[0]?.feedback.issues).toHaveLength(1)
    expect(h.settled[0]?.feedback.issues[0]?.quote).toBe('see')
    expect(h.settled[0]?.reviewKind).toBe('revision')
  })

  it('rejects a revision that silently drops a prior issue', async () => {
    const h = harness({
      snapshot: { prior: { versionId: 'v1', text, issues: [priorIssue] } }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'correctness' })
    h.control.resolve({
      issues: [],
      resolvedIssueIds: [],
      summaryL1: '没有发现问题。',
      estimatedLevel: 'B1'
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('failed')
    expect(state?.failure?.kind).toBe('invalid')
    expect(h.settled).toEqual([])
    expect(h.logs[0]?.failureKind).toBe('invalid')
  })

  it('infers a missing prior issue resolved when its exact quote is gone', async () => {
    const revised = 'She walked in that morning and ordered a latte.'
    const prior = {
      ...priorIssue,
      quote: 'entered in that morning',
      start: 4,
      end: 24,
      suggestedFix: 'walked in that morning',
      explanationL1: '这里的动词搭配更自然。'
    }
    const h = harness({
      snapshot: {
        text: revised,
        wordCount: 9,
        prior: { versionId: 'v1', text: 'She entered in that morning.', issues: [prior] }
      }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'correctness' })
    h.control.resolve({
      issues: [],
      resolvedIssueIds: [],
      summaryL1: '上次的问题都已解决，这次没有发现新的错误。',
      estimatedLevel: 'B1'
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state).toMatchObject({ status: 'settled-empty', issueCount: 0 })
    expect(h.settled[0]?.reviewKind).toBe('revision')
    expect(h.settled[0]?.resolvedIssues.map((issue) => issue.id)).toEqual(['i1'])
  })

  it('keeps the prior id when the model re-quotes the same issue without priorIssueId', async () => {
    const h = harness({
      snapshot: { prior: { versionId: 'v1', text, issues: [priorIssue] } }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'correctness' })
    h.control.resolve({
      issues: [
        {
          quote: 'go',
          occurrence: 1,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '上周末的事用过去时。'
        }
      ],
      resolvedIssueIds: [],
      summaryL1: '还有一处。',
      estimatedLevel: 'B1'
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('settled')
    expect(h.settled[0]?.feedback.issues[0]?.id).toBe('i1')
    expect(h.settled[0]?.resolvedIssues).toEqual([])
  })

  it('treats a null priorIssueId like an omitted id', async () => {
    const h = harness({
      snapshot: { prior: { versionId: 'v1', text, issues: [priorIssue] } }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'correctness' })
    h.control.resolve({
      issues: [
        {
          quote: 'go',
          occurrence: 1,
          priorIssueId: null,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '上周末的事用过去时。'
        }
      ],
      resolvedIssueIds: [],
      summaryL1: '还有一处。',
      estimatedLevel: 'B1'
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('settled')
    expect(h.settled[0]?.feedback.issues[0]?.id).toBe('i1')
    expect(h.settled[0]?.resolvedIssues).toEqual([])
  })
})

describe('goal-level improvement run', () => {
  it('settles one exemplar and files no correctness report', async () => {
    const h = harness({ snapshot: { mode: 'improvement' } })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'improvement' })
    h.control.resolve({
      improvedText: 'Last weekend I went to a coffee shop.',
      notesL1: ['过去时保持一致。', '地点表达更自然。', '句子结构清楚。']
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state).toMatchObject({
      status: 'settled',
      issueCount: null,
      filedIssueCount: 0,
      documentVersionId: 'v1'
    })
    expect(h.settled).toEqual([])
    expect(h.settledImprovements[0]?.improvement.improvedText).toBe(
      'Last weekend I went to a coffee shop.'
    )
    expect(h.settledImprovements[0]?.improvement.notesL1).toHaveLength(3)
  })

  it('rejects placeholder teaching notes before the document is written', async () => {
    const h = harness({ snapshot: { mode: 'improvement' } })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'improvement' })
    h.control.resolve({
      improvedText: 'A clean version.',
      notesL1: ['test', '提示二。', '提示三。']
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('failed')
    expect(state?.failure?.kind).toBe('invalid')
    expect(h.settledImprovements).toEqual([])
  })

  it('rejects the observed 280-word draft reduced to 38 words', async () => {
    const longText = Array.from({ length: 280 }, (_, index) => `word${index}`).join(' ')
    const h = harness({
      snapshot: { mode: 'improvement', text: longText, wordCount: 280 }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'improvement' })
    h.control.resolve({
      improvedText: Array.from({ length: 38 }, (_, index) => `short${index}`).join(' '),
      notesL1: ['过去时保持一致。', '句子结构清楚。', '衔接更自然。']
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('failed')
    expect(state?.failure?.kind).toBe('invalid')
    expect(h.logs[0]?.providerMessage).toContain('source-output-collapse')
    expect(h.settledImprovements).toEqual([])
  })

  it('settles a flattened 269-word improvement with valid notes', async () => {
    const paragraphs = Array.from({ length: 9 }, (_, line) =>
      Array.from({ length: line === 8 ? 29 : 30 }, (__, index) => `line${line}word${index}`).join(
        ' '
      )
    )
    const source = paragraphs.join('\n')
    const h = harness({
      snapshot: { mode: 'improvement', text: source, wordCount: 269 }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'improvement' })
    h.control.resolve({
      improvedText: paragraphs.join(' '),
      notesL1: ['段落顺序更自然。', '句子衔接更清楚。', '用词更准确。']
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('settled')
    expect(h.logs[0]?.providerMessage).toBeNull()
    expect(h.settledImprovements).toHaveLength(1)
  })

  it('salvages the model text and drops only a teaching note that invents a quote', async () => {
    const source = 'Last weekend I go to a coffee shop and meet a friend.'
    const improvedText = 'Last weekend I went to a coffee shop and met a friend.'
    const invented = 'never appears in either text'
    const h = harness({ snapshot: { mode: 'improvement', text: source, wordCount: 12 } })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'improvement' })
    h.control.resolve({
      improvedText,
      notesL1: [`把「${invented}」改成了更自然的表达。`, '句子结构清楚。', '衔接更自然。']
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state).toMatchObject({
      status: 'settled',
      issueCount: null,
      filedIssueCount: 0,
      documentVersionId: 'v1'
    })
    expect(h.settledImprovements[0]?.improvement.improvedText).toBe(improvedText)
    expect(h.settledImprovements[0]?.improvement.notesL1).toEqual([
      '句子结构清楚。',
      '衔接更自然。'
    ])
    expect(h.settledImprovements[0]?.notesWithheld).toBe(1)
    expect(h.logs[0]).toMatchObject({ failureKind: null, droppedNotes: 1 })
    expect(h.logs[0]?.droppedNoteEvidence).toHaveLength(1)
    expect(h.logs[0]?.droppedNoteEvidence?.[0]).toMatchObject({ index: 0, script: 'latin' })
    expect(typeof h.logs[0]?.droppedNoteEvidence?.[0]?.similarity).toBe('number')
    expect(JSON.stringify(h.logs[0])).not.toContain(invented)
    expect(JSON.stringify(h.logs[0])).not.toContain(source)
  })

  it('settles when every teaching note is withheld', async () => {
    const source = 'Last weekend I go to a coffee shop and meet a friend.'
    const h = harness({ snapshot: { mode: 'improvement', text: source, wordCount: 12 } })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'improvement' })
    h.control.resolve({
      improvedText: 'Last weekend I went to a coffee shop and met a friend.',
      notesL1: [
        '把「never appears in either text」改成了更自然的表达。',
        '另一个「also invented wording here」也不存在。'
      ]
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('settled')
    expect(h.settledImprovements[0]?.improvement.notesL1).toEqual([])
    expect(h.settledImprovements[0]?.notesWithheld).toBe(2)
    expect(h.logs[0]).toMatchObject({ failureKind: null, droppedNotes: 2 })
    expect(h.logs[0]?.droppedNoteEvidence).toHaveLength(2)
  })

  it('counts CJK characters for the same collapse guard', async () => {
    const h = harness({
      snapshot: { mode: 'improvement', text: '字'.repeat(280), wordCount: 280, unit: 'character' }
    })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'improvement' })
    h.control.resolve({
      improvedText: '短'.repeat(38),
      notesL1: ['过去时保持一致。', '句子结构清楚。', '衔接更自然。']
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('failed')
    expect(h.logs[0]?.providerMessage).toContain('source-output-collapse')
  })

  it('settles a complete improvement and logs safe prompt and unit metadata', async () => {
    const source = 'Last weekend I go to a coffee shop and meet a friend.'
    const h = harness({ snapshot: { mode: 'improvement', text: source, wordCount: 12 } })
    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'improvement' })
    h.control.resolve({
      improvedText: 'Last weekend I went to a coffee shop and met a friend.',
      notesL1: ['过去时保持一致。', '句子结构清楚。', '衔接更自然。']
    })

    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('settled')
    expect(h.settledImprovements).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({
      feature: 'improvement',
      mode: 'improvement',
      promptVersion: 'test-version',
      inputUnits: 12,
      outputUnits: 12,
      finishReason: null,
      droppedNotes: 0
    })
    expect(h.logs[0]?.droppedNoteEvidence).toBeUndefined()
    expect(JSON.stringify(h.logs[0])).not.toContain(source)
  })

  it('rejects provider finishReason length even when the JSON parsed', async () => {
    const modelOutput = {
      improvedText: 'Last weekend I went to a coffee shop and met a friend.',
      notesL1: ['过去时保持一致。', '句子结构清楚。', '衔接更自然。']
    }
    const provider = createImprovementProvider(
      {
        name: 'Mock',
        baseUrl: 'https://api.example.com/v1',
        resolvedBaseUrl: null,
        modelId: 'mock-model',
        apiKey: null
      },
      {
        streamObject: () => ({
          fullStream: iterate([
            { type: 'text-delta', textDelta: JSON.stringify(modelOutput) },
            { type: 'object', object: modelOutput },
            { type: 'finish', finishReason: 'length' }
          ]),
          object: Promise.resolve(modelOutput)
        })
      }
    )
    const h = harness({
      modelProvider: provider,
      snapshot: {
        mode: 'improvement',
        text: 'Last weekend I go to a coffee shop and meet a friend.',
        wordCount: 12
      }
    })

    await h.controller.start({ profileId: 'p1', documentId: 'd1', mode: 'improvement' })
    const state = await h.controller.waitFor({ profileId: 'p1', documentId: 'd1' })
    expect(state?.status).toBe('failed')
    expect(state?.failure?.kind).toBe('invalid')
    expect(h.logs[0]?.finishReason).toBe('length')
    expect(h.settledImprovements).toEqual([])
  })
})
