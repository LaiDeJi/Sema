import { describe, expect, it } from 'vitest'
import type { ShadowJudgement } from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import type { RunTimers } from '../llm/run-timers'
import {
  createShadowJudgeController,
  type ShadowJudgeController,
  type ShadowJudgeProvider,
  type ShadowJudgeSnapshot
} from './run-controller'
import type { ShadowJudgeState } from '@sema/shared'

const snapshot: ShadowJudgeSnapshot = {
  profileId: 'p1',
  documentId: 'd1',
  documentVersionId: 'v2',
  attemptUnits: 7,
  modelId: 'deepseek-chat',
  apiKey: 'sk-secret',
  connectionId: 'cred-1',
  endpointHost: 'api.example.com',
  baseUrl: 'https://api.example.com',
  prompt: { system: 'system', prompt: 'prompt', version: '2026-12-03.2' },
  provider: null as unknown as ShadowJudgeProvider
}

const judged: ShadowJudgement = {
  verdict: 'closeToGoal',
  noteL1: '意思保住了，搭配还可以再稳一点。'
}

interface ControlledProvider {
  provider: ShadowJudgeProvider
  input(): Parameters<ShadowJudgeProvider['stream']>[0]
  resolve(value: unknown): void
  reject(error: unknown): void
  calls: number
}

function controlledProvider(): ControlledProvider {
  let input: Parameters<ShadowJudgeProvider['stream']>[0] | null = null
  let resolve!: (value: ShadowJudgement) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<ShadowJudgement>((res, rej) => {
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
  controller: ShadowJudgeController
  clock: ReturnType<typeof fakeClock>
  control: ControlledProvider
  states: ShadowJudgeState[]
  logs: LogRecord[]
  loads: number
}

function harness(
  overrides: {
    control?: ControlledProvider
    snapshot?: Partial<ShadowJudgeSnapshot>
    loadError?: Error
  } = {}
): Harness {
  const clock = fakeClock()
  const control = overrides.control ?? controlledProvider()
  const states: ShadowJudgeState[] = []
  const logs: LogRecord[] = []
  let loads = 0

  const controller = createShadowJudgeController({
    timers: clock.timers,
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

const start = {
  profileId: 'p1',
  documentId: 'd1',
  documentVersionId: 'v2',
  attempt: 'Last weekend I visited a small cafe.',
  runId: 'run-1'
}

describe('shadow judgement run', () => {
  it('runs status-only and settles once as judged', async () => {
    const h = harness()
    const started = await h.controller.start(start)

    expect(started).toMatchObject({
      runId: 'run-1',
      status: 'running',
      judgement: null,
      failure: null,
      slow: false
    })
    expect(h.control.input().prompt).toBe('prompt')
    expect(h.control.input().system).toBe('system')

    h.control.resolve(judged)
    const settled = await h.controller.waitFor('run-1')

    expect(settled).toMatchObject({
      status: 'judged',
      judgement: judged,
      failure: null
    })
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({
      profileId: 'p1',
      surface: 'feedback',
      failureKind: null,
      endpointHost: 'api.example.com',
      model: 'deepseek-chat',
      elapsedMs: 0,
      feature: 'shadow-judge',
      mode: 'improvement',
      promptVersion: '2026-12-03.2',
      inputUnits: 7
    })
    expect(h.states.every((state) => !('attempt' in state))).toBe(true)
    expect(h.states.every((state) => !('apiKey' in state))).toBe(true)
  })

  it('settles a failed call with safe failure copy and logs it', async () => {
    const h = harness()
    await h.controller.start(start)
    h.control.reject(
      Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }
      })
    )

    const settled = await h.controller.waitFor('run-1')
    expect(settled).toMatchObject({
      status: 'failed',
      judgement: null,
      failure: { kind: 'network', scope: 'remote' }
    })
    expect(JSON.stringify(settled)).not.toContain('ECONNREFUSED')
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({
      feature: 'shadow-judge',
      failureKind: 'network',
      providerMessage: 'fetch failed'
    })
  })

  it('treats an invalid model verdict as failed, not as a crash', async () => {
    const h = harness()
    await h.controller.start(start)
    h.control.resolve({ verdict: 'solved', noteL1: '改对了。' })

    expect(await h.controller.waitFor('run-1')).toMatchObject({
      status: 'failed',
      failure: { kind: 'invalid' }
    })
  })

  it('turns a missing or invalid version into a failure without a request', async () => {
    const h = harness({ loadError: new Error('shadow-version-not-complete') })
    const started = await h.controller.start(start)

    expect(started).toMatchObject({ status: 'failed', failure: { kind: 'invalid' } })
    expect(h.control.calls).toBe(0)
    expect(h.logs).toEqual([])
  })

  it('keeps a cancel during snapshot loading terminal and does not fail twice', async () => {
    let rejectLoad!: (error: unknown) => void
    const logs: LogRecord[] = []
    const states: ShadowJudgeState[] = []
    const controller = createShadowJudgeController({
      loadSnapshot: () =>
        new Promise((_, reject) => {
          rejectLoad = reject
        }),
      log: (record) => {
        logs.push(record)
        return Promise.resolve()
      },
      onChanged: (state) => states.push(state)
    })

    const started = controller.start(start)
    await flush()
    expect(controller.state('run-1')?.status).toBe('running')

    expect(await controller.cancel({ runId: 'run-1' })).toMatchObject({ status: 'cancelled' })
    rejectLoad(new Error('late load failure'))
    await flush()

    expect(controller.state('run-1')?.status).toBe('cancelled')
    expect(logs).toEqual([])
    expect((await started).status).toBe('cancelled')
    expect(states.at(-1)?.status).toBe('cancelled')
  })

  it('cancels once, aborts the request, and never settles afterwards', async () => {
    const h = harness()
    await h.controller.start(start)
    const cancelled = await h.controller.cancel({ runId: 'run-1' })

    expect(cancelled).toMatchObject({ status: 'cancelled', failure: null })
    expect(h.control.input().signal.aborted).toBe(true)

    h.control.resolve(judged)
    await flush()
    expect(h.controller.state('run-1')?.status).toBe('cancelled')
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({ feature: 'shadow-judge', failureKind: null })
  })

  it('is a no-op when cancelled after the settle', async () => {
    const h = harness()
    await h.controller.start(start)
    h.control.resolve(judged)
    await h.controller.waitFor('run-1')

    expect(await h.controller.cancel({ runId: 'run-1' })).toMatchObject({ status: 'judged' })
  })

  it('rejects a cancel for an unknown run id', async () => {
    const h = harness()
    await expect(h.controller.cancel({ runId: 'someone-else' })).rejects.toThrow('run-not-found')
  })

  it('returns the live run for a repeated start and never starts a second call', async () => {
    const h = harness()
    const first = await h.controller.start(start)
    expect((await h.controller.start(start)).runId).toBe(first.runId)
    expect(h.control.calls).toBe(1)
  })

  it('times out at 45 seconds without bytes and aborts the request', async () => {
    const h = harness()
    await h.controller.start(start)
    h.clock.advance(45_000)

    expect(h.controller.state('run-1')).toMatchObject({
      status: 'failed',
      failure: { kind: 'timeout', timeoutReason: 'zero-bytes' }
    })
    expect(h.control.input().signal.aborted).toBe(true)
    expect(h.logs[0]).toMatchObject({ feature: 'shadow-judge', failureKind: 'timeout' })
  })

  it('marks the run slow at 20 seconds without settling it', async () => {
    const h = harness()
    await h.controller.start(start)
    h.clock.advance(20_000)

    expect(h.controller.state('run-1')).toMatchObject({ status: 'running', slow: true })
  })
})
