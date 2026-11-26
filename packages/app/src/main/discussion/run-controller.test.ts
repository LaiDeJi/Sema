import { describe, expect, it } from 'vitest'
import type { DiscussionOutput, DiscussionState } from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import type { RunTimers } from '../llm/run-timers'
import {
  createDiscussionController,
  type DiscussionProvider,
  type DiscussionSnapshot
} from './run-controller'

const snapshot: DiscussionSnapshot = {
  profileId: 'p1',
  documentId: 'd1',
  documentVersionId: 'v1',
  issueId: 'i1',
  question: '为什么这里用 went？',
  modelId: 'deepseek-chat',
  apiKey: 'sk-secret',
  connectionId: 'cred-1',
  endpointHost: 'api.example.com',
  baseUrl: 'https://api.example.com',
  prompt: { system: 'system', prompt: 'prompt' },
  provider: null as unknown as DiscussionProvider
}

interface ControlledProvider {
  provider: DiscussionProvider
  input(): Parameters<DiscussionProvider['stream']>[0]
  resolve(value: DiscussionOutput): void
  reject(error: unknown): void
}

function controlledProvider(): ControlledProvider {
  let input: Parameters<DiscussionProvider['stream']>[0] | null = null
  let resolve!: (value: DiscussionOutput) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<DiscussionOutput>((res, rej) => {
    resolve = res
    reject = rej
  })
  return {
    provider: {
      stream: (next) => {
        input = next
        return promise
      }
    },
    input: () => {
      if (!input) throw new Error('provider not called yet')
      return input
    },
    resolve,
    reject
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
  controller: ReturnType<typeof createDiscussionController>
  clock: ReturnType<typeof fakeClock>
  control: ControlledProvider
  states: DiscussionState[]
  logs: LogRecord[]
  answers: string[]
}

function harness(): Harness {
  const clock = fakeClock()
  const control = controlledProvider()
  const states: DiscussionState[] = []
  const logs: LogRecord[] = []
  const answers: string[] = []
  let runs = 0
  const controller = createDiscussionController({
    timers: clock.timers,
    newRunId: () => `run-${++runs}`,
    loadSnapshot: () => Promise.resolve({ ...snapshot, provider: control.provider }),
    appendAnswer: (_snapshot, answerL1) => {
      answers.push(answerL1)
      return Promise.resolve()
    },
    log: (record) => {
      logs.push(record)
      return Promise.resolve()
    },
    applyVerification: () => Promise.resolve(),
    onChanged: (state) => states.push(state)
  })
  return { controller, clock, control, states, logs, answers }
}

const identity = {
  profileId: 'p1',
  documentId: 'd1',
  documentVersionId: 'v1',
  issueId: 'i1'
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('follow-up run', () => {
  it('streams status-only, appends one L1 answer, and settles once', async () => {
    const h = harness()
    const started = await h.controller.start({ ...identity, question: '为什么？' })
    expect(started).toMatchObject({ status: 'running', failure: null, slow: false })
    expect(h.control.input().prompt).toBe('prompt')
    expect(h.control.input().system).toBe('system')

    h.control.resolve({ answerL1: '因为这是过去发生的事。' })
    const settled = await h.controller.waitFor(identity)
    expect(settled).toMatchObject({ status: 'settled', failure: null })
    expect(h.answers).toEqual(['因为这是过去发生的事。'])
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]).toMatchObject({
      profileId: 'p1',
      surface: 'discussion',
      failureKind: null,
      endpointHost: 'api.example.com',
      model: 'deepseek-chat',
      httpStatus: null,
      providerMessage: null
    })
    expect(h.states.every((state) => !('apiKey' in state))).toBe(true)
  })

  it('fails without appending an answer and keeps the provider text in the log', async () => {
    const h = harness()
    await h.controller.start({ ...identity, question: '为什么？' })
    h.control.reject(
      Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }
      })
    )

    const failed = await h.controller.waitFor(identity)
    expect(failed).toMatchObject({
      status: 'failed',
      failure: { kind: 'network', scope: 'remote' }
    })
    expect(h.answers).toEqual([])
    expect(h.logs[0]).toMatchObject({ surface: 'discussion', failureKind: 'network' })
    await flush()
  })

  it('times out without writing the answer', async () => {
    const h = harness()
    await h.controller.start({ ...identity, question: '为什么？' })
    h.clock.advance(45_000)

    const failed = await h.controller.waitFor(identity)
    expect(failed).toMatchObject({
      status: 'failed',
      failure: { kind: 'timeout', timeoutReason: 'zero-bytes' }
    })
    expect(h.answers).toEqual([])
    expect(h.logs[0]).toMatchObject({ failureKind: 'timeout' })
  })

  it('cancels once and never commits a late answer', async () => {
    const h = harness()
    const started = await h.controller.start({ ...identity, question: '为什么？' })
    const cancelled = await h.controller.cancel({ ...identity, runId: started.runId })
    expect(cancelled).toMatchObject({ status: 'cancelled', failure: null })

    h.control.resolve({ answerL1: '迟到的回答。' })
    await flush()
    expect(h.answers).toEqual([])
    expect(h.controller.state(identity)).toMatchObject({ status: 'cancelled' })
    expect(h.logs).toHaveLength(1)
  })

  it('does not duplicate a live run when start is clicked again', async () => {
    const h = harness()
    const first = await h.controller.start({ ...identity, question: '为什么？' })
    const second = await h.controller.start({ ...identity, question: '再问一次？' })
    expect(second.runId).toBe(first.runId)
    expect(h.control.input().prompt).toBe('prompt')
  })
})
