import { describe, expect, it } from 'vitest'
import type { SecondOpinionOutput, SecondOpinionState } from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import {
  createSecondOpinionController,
  type SecondOpinionProvider,
  type SecondOpinionSnapshot,
  type SecondOpinionController
} from './run-controller'
import type { RunTimers } from '../llm/run-timers'

const snapshot: SecondOpinionSnapshot = {
  profileId: 'p1',
  eventId: 'e1',
  sentence: 'Last weekend I go to a coffee shop.',
  targetStart: 15,
  targetEnd: 17,
  l1: 'zh-Hans',
  modelId: 'deepseek-chat',
  apiKey: 'sk-secret',
  connectionId: 'cred-1',
  endpointHost: 'api.example.com',
  baseUrl: 'https://api.example.com',
  prompt: { system: 'system', prompt: 'prompt' },
  provider: null as unknown as SecondOpinionProvider
}

const agreed: SecondOpinionOutput = { agrees: true }
const disagreed: SecondOpinionOutput = { agrees: false, reasonL1: '这里用过去时也对。' }

interface ControlledProvider {
  provider: SecondOpinionProvider
  input(): Parameters<SecondOpinionProvider['stream']>[0]
  resolve(value: unknown): void
  reject(error: unknown): void
  calls: number
}

function controlledProvider(): ControlledProvider {
  let input: Parameters<SecondOpinionProvider['stream']>[0] | null = null
  let resolve!: (value: SecondOpinionOutput) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<SecondOpinionOutput>((res, rej) => {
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
    resolve,
    reject,
    calls: 0
  }
  return control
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
  controller: SecondOpinionController
  clock: ReturnType<typeof fakeClock>
  control: ControlledProvider
  states: SecondOpinionState[]
  logs: LogRecord[]
  loads: number
}

function harness(
  overrides: {
    control?: ControlledProvider
    snapshot?: Partial<SecondOpinionSnapshot>
    loadError?: Error
  } = {}
): Harness {
  const clock = fakeClock()
  const control = overrides.control ?? controlledProvider()
  const states: SecondOpinionState[] = []
  const logs: LogRecord[] = []
  let loads = 0
  let runCounter = 0

  const controller = createSecondOpinionController({
    timers: clock.timers,
    newRunId: () => `run-${++runCounter}`,
    loadSnapshot: () => {
      loads += 1
      if (overrides.loadError) return Promise.reject(overrides.loadError)
      return Promise.resolve({
        ...snapshot,
        ...overrides.snapshot,
        provider: control.provider
      })
    },
    log: (record) => {
      logs.push(record)
      return Promise.resolve()
    },
    onChanged: (state) => states.push(state)
  })

  return { controller, clock, control, states, logs, loads }
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function current(h: Harness): SecondOpinionState {
  const state = h.controller.state({ eventId: 'e1' })
  if (!state) throw new Error('no run state')
  return state
}

const identity = { eventId: 'e1' }
const startIdentity = { ...identity, profileId: 'p1' }

describe('second opinion run', () => {
  it('runs status-only and settles once as agreed', async () => {
    const h = harness()
    const started = await h.controller.start(startIdentity)

    expect(started).toMatchObject({
      runId: 'run-1',
      status: 'running',
      outcome: null,
      reasonL1: null,
      failure: null,
      slow: false
    })
    expect(h.control.input().prompt).toBe('prompt')
    expect(h.control.input().system).toBe('system')

    h.control.resolve(agreed)
    const settled = await h.controller.waitFor(identity)

    expect(settled).toMatchObject({
      status: 'settled',
      outcome: 'agreed',
      reasonL1: null,
      failure: null
    })
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({
      profileId: 'p1',
      surface: 'second-opinion',
      failureKind: null,
      endpointHost: 'api.example.com',
      model: 'deepseek-chat',
      httpStatus: null,
      providerMessage: null,
      elapsedMs: 0
    })
    // The key is redaction data, never renderer state.
    expect(h.states.every((state) => !('apiKey' in state))).toBe(true)
  })

  it('settles as disagreed with the short L1 reason', async () => {
    const h = harness()
    await h.controller.start(startIdentity)
    h.control.resolve(disagreed)

    expect(await h.controller.waitFor(identity)).toMatchObject({
      status: 'settled',
      outcome: 'disagreed',
      reasonL1: '这里用过去时也对。'
    })
  })

  it('settles an offline or failed call as unavailable and logs the raw reason', async () => {
    const h = harness()
    await h.controller.start(startIdentity)
    h.control.reject(
      Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }
      })
    )

    const settled = await h.controller.waitFor(identity)
    expect(settled).toMatchObject({
      status: 'settled',
      outcome: 'unavailable',
      reasonL1: null,
      failure: { kind: 'network', scope: 'remote' }
    })
    expect(JSON.stringify(settled)).not.toContain('ECONNREFUSED')
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({
      surface: 'second-opinion',
      failureKind: 'network',
      providerMessage: 'fetch failed'
    })
  })

  it('treats invalid model output as unavailable, not as a crash', async () => {
    const h = harness()
    await h.controller.start(startIdentity)
    h.control.resolve({ agrees: 'maybe', reasonL1: 42 })

    expect(await h.controller.waitFor(identity)).toMatchObject({
      status: 'settled',
      outcome: 'unavailable',
      failure: { kind: 'invalid' }
    })
  })

  it('turns a missing event or snapshot into unavailable without a request', async () => {
    const h = harness({ loadError: new Error('journal-event-not-found') })
    const started = await h.controller.start(startIdentity)

    expect(started).toMatchObject({ status: 'settled', outcome: 'unavailable' })
    expect(h.control.calls).toBe(0)
    expect(h.logs).toEqual([])
  })

  it('cancels once, aborts the request, and never settles afterwards', async () => {
    const h = harness()
    const started = await h.controller.start(startIdentity)
    const cancelled = await h.controller.cancel({ ...identity, runId: started.runId })

    expect(cancelled).toMatchObject({ status: 'cancelled', outcome: null, failure: null })
    expect(h.control.input().signal.aborted).toBe(true)

    h.control.resolve(agreed)
    await flush()
    expect(current(h).status).toBe('cancelled')
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({ surface: 'second-opinion', failureKind: null })
  })

  it('is a no-op when cancelled after the settle', async () => {
    const h = harness()
    const started = await h.controller.start(startIdentity)
    h.control.resolve(disagreed)
    await h.controller.waitFor(identity)

    const result = await h.controller.cancel({ ...identity, runId: started.runId })
    expect(result).toMatchObject({ status: 'settled', outcome: 'disagreed' })
    expect(current(h)).toMatchObject({ status: 'settled', outcome: 'disagreed' })
  })

  it('ignores a cancel for a different run id', async () => {
    const h = harness()
    await h.controller.start(startIdentity)
    const result = await h.controller.cancel({ ...identity, runId: 'someone-else' })
    expect(result.status).toBe('running')
    expect(h.control.input().signal.aborted).toBe(false)
  })

  it('returns the live run for a repeated start and starts a new run after settle', async () => {
    const h = harness()
    const first = await h.controller.start(startIdentity)
    expect((await h.controller.start(startIdentity)).runId).toBe(first.runId)
    expect(h.control.calls).toBe(1)

    h.control.resolve(agreed)
    await h.controller.waitFor(identity)

    const retried = await h.controller.start(startIdentity)
    expect(retried).toMatchObject({ runId: 'run-2', status: 'running', outcome: null })
    expect(h.control.calls).toBe(2)
  })

  it('times out at 45 seconds without bytes and reports unavailable', async () => {
    const h = harness()
    await h.controller.start(startIdentity)
    h.clock.advance(45_000)

    expect(current(h)).toMatchObject({
      status: 'settled',
      outcome: 'unavailable',
      failure: { kind: 'timeout', timeoutReason: 'zero-bytes' }
    })
    expect(h.control.input().signal.aborted).toBe(true)
    expect(h.logs[0]).toMatchObject({ surface: 'second-opinion', failureKind: 'timeout' })
  })

  it('marks the run slow at 20 seconds without settling it', async () => {
    const h = harness()
    await h.controller.start(startIdentity)
    h.clock.advance(20_000)

    expect(current(h)).toMatchObject({ status: 'running', slow: true })
  })
})
