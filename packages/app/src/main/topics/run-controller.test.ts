import { APICallError } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  TopicBatchSchema,
  TopicGenerateRequestSchema,
  type TopicBatch,
  type TopicRunState
} from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import {
  createTopicRunController,
  type TopicRunSnapshot,
  type TopicRunTimers
} from './run-controller'

const request = TopicGenerateRequestSchema.parse({
  profileId: 'p1',
  count: 3,
  excludeCurrentKeys: [],
  excludeTopicKeys: []
})

const batch: TopicBatch = TopicBatchSchema.parse({
  id: 'batch-1',
  createdAt: '2026-11-22T08:00:00.000Z',
  basis: {
    level: { framework: 'cefr', level: 'B1' },
    l1: 'zh-Hans',
    targetLanguage: 'en',
    targetWords: 100,
    unit: 'word',
    scenarios: [],
    topCategories: [],
    usedTopicCount: 0,
    refinement: null
  },
  candidates: [
    {
      key: 'candidate-1',
      title: 'A morning at the market',
      prompt: 'Describe a morning at a busy market.',
      whyL1: '日常叙事。',
      starter: {
        text: 'I had just arrived when the rain started.',
        glossL1: '我刚到，雨就下起来了。'
      },
      targetWords: 100,
      unit: 'word'
    }
  ]
})

function fakeClock() {
  let time = 0
  let nextId = 1
  const timers = new Map<number, { at: number; run: () => void }>()
  const api: TopicRunTimers = {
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
    timers: api,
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
  controller: ReturnType<typeof createTopicRunController>
  clock: ReturnType<typeof fakeClock>
  states: TopicRunState[]
  logs: LogRecord[]
  verifications: string[]
  settledBatches: TopicBatch[]
  snapshot: TopicRunSnapshot
  resolve(value: TopicBatch | null): void
  reject(error: unknown): void
  bytes(): void
  finishReason(reason: string | null): void
  calls(): number
}

function harness(overrides: Partial<TopicRunSnapshot> = {}, settleSucceeds = true): Harness {
  const clock = fakeClock()
  const states: TopicRunState[] = []
  const logs: LogRecord[] = []
  const verifications: string[] = []
  const settledBatches: TopicBatch[] = []
  let resolve!: (value: TopicBatch | null) => void
  let reject!: (error: unknown) => void
  let callCount = 0
  let byteHandler: (() => void) | null = null
  let finishReasonHandler: ((reason: string | null) => void) | null = null
  const snapshot: TopicRunSnapshot = {
    profileId: 'p1',
    request,
    modelId: 'mock-model',
    apiKey: null,
    connectionId: 'cred-1',
    endpointHost: '127.0.0.1:11434',
    baseUrl: 'http://127.0.0.1:11434',
    ...overrides
  }
  const controller = createTopicRunController({
    loadSnapshot: () => Promise.resolve(snapshot),
    generate: (_snapshot, input) => {
      callCount += 1
      byteHandler = input.onBytes
      finishReasonHandler = input.onFinishReason ?? null
      return new Promise<TopicBatch | null>((res, rej) => {
        resolve = res
        reject = rej
      })
    },
    onSettled: (_snapshot, settled) => {
      settledBatches.push(settled)
      return settleSucceeds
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
    },
    timers: clock.timers,
    newRunId: () => 'run-1'
  })
  return {
    controller,
    clock,
    states,
    logs,
    verifications,
    settledBatches,
    snapshot,
    resolve: (value) => {
      resolve(value)
    },
    reject: (error) => {
      reject(error)
    },
    bytes: () => byteHandler?.(),
    finishReason: (reason) => finishReasonHandler?.(reason),
    calls: () => callCount
  }
}

describe('topic run controller', () => {
  it('publishes a running state first and settles once with the batch', async () => {
    const test = harness()
    const started = await test.controller.start(request)
    expect(started.status).toBe('running')
    expect(started.batch).toBeNull()
    expect(test.states.map((state) => state.status)).toEqual(['running'])

    test.resolve(batch)
    const settled = await test.controller.waitFor({ profileId: 'p1' })
    expect(settled?.status).toBe('settled')
    expect(settled?.batch?.id).toBe('batch-1')
    expect(test.states.filter((state) => state.status === 'settled')).toHaveLength(1)
    expect(test.states.at(-1)?.batch?.candidates[0]?.key).toBe('candidate-1')
    expect(test.settledBatches.map((entry) => entry.id)).toEqual(['batch-1'])
    expect(test.verifications).toEqual(['success'])
    expect(test.logs[0]).toMatchObject({ surface: 'topics', failureKind: null })
  })

  it('logs the provider finish reason for the topic run', async () => {
    const test = harness()
    await test.controller.start(request)
    test.finishReason('stop')
    test.resolve(batch)
    await test.controller.waitFor({ profileId: 'p1' })
    expect(test.logs[0]?.finishReason).toBe('stop')
  })

  it('publishes a cancelled settle when reset aborts a live run', async () => {
    const test = harness()
    await test.controller.start(request)
    expect(test.states.map((state) => state.status)).toEqual(['running'])
    test.controller.reset({ profileId: 'p1' })
    expect(test.states.map((state) => state.status)).toEqual(['running', 'cancelled'])
    expect(test.controller.state({ profileId: 'p1' })).toBeNull()
  })

  it('marks a batch as session-only when the durable write reports failure', async () => {
    const test = harness({}, false)
    await test.controller.start(request)
    test.resolve(batch)
    const settled = await test.controller.waitFor({ profileId: 'p1' })
    expect(settled?.status).toBe('settled')
    expect(settled?.cacheSaved).toBe(false)
    expect(settled?.batch?.id).toBe('batch-1')
  })

  it('settles a 0-topic result as the empty success, not a failure', async () => {
    const test = harness()
    await test.controller.start(request)
    test.resolve(null)
    const settled = await test.controller.waitFor({ profileId: 'p1' })
    expect(settled?.status).toBe('settled-empty')
    expect(settled?.batch).toBeNull()
    expect(settled?.failure).toBeNull()
    expect(test.settledBatches).toEqual([])
  })

  it('maps provider failures to the shared reason and keeps the batch empty', async () => {
    const test = harness()
    await test.controller.start(request)
    test.reject(
      new APICallError({
        message: 'unauthorized',
        url: 'http://127.0.0.1:11434/v1/chat/completions',
        requestBodyValues: {},
        statusCode: 401,
        responseBody: '{"error":"bad key"}'
      })
    )
    const settled = await test.controller.waitFor({ profileId: 'p1' })
    expect(settled?.status).toBe('failed')
    expect(settled?.failure?.kind).toBe('auth')
    expect(settled?.batch).toBeNull()
    expect(test.logs[0]).toMatchObject({
      surface: 'topics',
      failureKind: 'auth',
      httpStatus: 401
    })
    expect(test.logs[0]?.providerMessage).toContain('bad key')
    expect(test.verifications).toEqual(['auth'])
  })

  it('cancels an in-flight run with the matching id and logs it once', async () => {
    const test = harness()
    await test.controller.start(request)
    const cancelled = await test.controller.cancel({ profileId: 'p1', runId: 'run-1' })
    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.batch).toBeNull()
    expect(test.logs).toHaveLength(1)
    expect(test.logs[0]).toMatchObject({ surface: 'topics', failureKind: null })

    // A provider settle after cancel is discarded.
    test.resolve(batch)
    await Promise.resolve()
    expect(test.controller.state({ profileId: 'p1' })?.status).toBe('cancelled')
  })

  it('holds a cancel while the durable settle is in flight', async () => {
    const clock = fakeClock()
    let resolveGeneration!: (value: TopicBatch | null) => void
    let finishSettle!: () => void
    const controller = createTopicRunController({
      loadSnapshot: () =>
        Promise.resolve({
          profileId: 'p1',
          request,
          modelId: 'mock-model',
          apiKey: null,
          connectionId: 'cred-1',
          endpointHost: '127.0.0.1:11434',
          baseUrl: 'http://127.0.0.1:11434'
        }),
      generate: () =>
        new Promise<TopicBatch | null>((resolve) => {
          resolveGeneration = resolve
        }),
      onSettled: () =>
        new Promise<boolean>((resolve) => {
          finishSettle = () => resolve(true)
        }),
      log: () => Promise.resolve(),
      applyVerification: () => Promise.resolve(),
      onChanged: () => {},
      timers: clock.timers,
      newRunId: () => 'run-1'
    })

    await controller.start(request)
    resolveGeneration(batch)
    await Promise.resolve()
    await Promise.resolve()

    const held = await controller.cancel({ profileId: 'p1', runId: 'run-1' })
    expect(held.status).toBe('running')
    expect(held.settling).toBe(true)
    finishSettle()
    const settled = await controller.waitFor({ profileId: 'p1' })
    expect(settled?.status).toBe('settled')
  })

  it('ignores a cancel for another run id and a cancel after settle', async () => {
    const test = harness()
    await test.controller.start(request)
    const wrong = await test.controller.cancel({ profileId: 'p1', runId: 'run-old' })
    expect(wrong.status).toBe('running')
    test.resolve(batch)
    await test.controller.waitFor({ profileId: 'p1' })
    const late = await test.controller.cancel({ profileId: 'p1', runId: 'run-1' })
    expect(late.status).toBe('settled')
    expect(test.logs).toHaveLength(1)
  })

  it('keeps one live run per profile', async () => {
    const test = harness()
    const first = await test.controller.start(request)
    const second = await test.controller.start({ ...request, count: 1 })
    expect(second.runId).toBe(first.runId)
    expect(test.calls()).toBe(1)
  })

  it('reports slow at 20 s and the timeout failure at 45 s with no bytes', async () => {
    const test = harness()
    await test.controller.start(request)
    test.clock.advance(20_000)
    expect(test.controller.state({ profileId: 'p1' })?.slow).toBe(true)

    test.clock.advance(25_000)
    const settled = await test.controller.waitFor({ profileId: 'p1' })
    expect(settled?.status).toBe('failed')
    expect(settled?.failure).toMatchObject({ kind: 'timeout', timeoutReason: 'zero-bytes' })
    expect(test.logs[0]?.failureKind).toBe('timeout')
  })

  it('keeps the 120 s hard cap even when bytes keep arriving', async () => {
    const test = harness()
    await test.controller.start(request)
    test.clock.advance(40_000)
    test.bytes()
    test.clock.advance(40_000)
    test.bytes()
    expect(test.controller.state({ profileId: 'p1' })?.status).toBe('running')
    test.clock.advance(40_000)
    const settled = await test.controller.waitFor({ profileId: 'p1' })
    expect(settled?.status).toBe('failed')
    expect(settled?.failure).toMatchObject({ kind: 'timeout', timeoutReason: 'hard-cap' })
  })

  it('rejects a start whose snapshot cannot be read', async () => {
    const clock = fakeClock()
    const states: TopicRunState[] = []
    const logs: LogRecord[] = []
    const controller = createTopicRunController({
      loadSnapshot: () => Promise.reject(new Error('connection-missing')),
      generate: () => Promise.resolve(batch),
      onSettled: () => true,
      log: (record) => {
        logs.push(record)
        return Promise.resolve()
      },
      applyVerification: () => Promise.resolve(),
      onChanged: (state) => {
        states.push(state)
      },
      timers: clock.timers,
      newRunId: () => 'run-1'
    })
    const started = await controller.start(request)
    expect(started.status).toBe('failed')
    expect(states.at(-1)?.failure?.kind).toBe('invalid')
    expect(logs).toHaveLength(0)
  })
})
