import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  IPC,
  RUN_SLOW_MS,
  type DrillGenerationState,
  type DrillJudgement,
  type DrillJudgeState,
  type DrillLength,
  type JournalEvent,
  type JournalIssueEvent,
  type ProfileSettings
} from '@sema/shared'
import type { RunTimers } from '../llm/run-timers'
import type { DrillProvider, DrillStreamInput } from './provider'
import { createDrillStore } from './drill-store'
import { createDrillService, type DrillCallContext, type DrillService } from './drill-service'
import { broadcastDrillJudge, registerDrillsIpc } from './register-drills'

const electronMock = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, raw: unknown) => unknown>(),
  sent: [] as Array<{ channel: string; payload: unknown }>
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, raw: unknown) => unknown) => {
      electronMock.handlers.set(channel, handler)
    }
  },
  BrowserWindow: {
    getAllWindows: () => [
      {
        isDestroyed: () => false,
        webContents: {
          send: (channel: string, payload: unknown) => electronMock.sent.push({ channel, payload })
        }
      },
      {
        isDestroyed: () => true,
        webContents: {
          send: () => {
            throw new Error('destroyed window')
          }
        }
      }
    ]
  }
}))

const tempDirs: string[] = []
const baseTime = new Date('2026-11-20T12:00:00.000Z')

const profile: ProfileSettings = {
  schemaVersion: 1,
  id: 'p1',
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: []
}

const sentence = 'Yesterday I go to a coffee shop.'
const second = 'The barista ask me a question.'

function issueEvent(id: string, overrides: Partial<JournalIssueEvent> = {}): JournalIssueEvent {
  const base: JournalIssueEvent = {
    v: 1,
    id,
    kind: 'issue',
    profileId: 'p1',
    documentId: 'doc1',
    documentVersionId: 'v1',
    documentTitle: 'A Late Latte',
    documentKind: 'free',
    filedAt: '2026-11-18T04:00:00.000Z',
    source: 'feedback',
    sentence,
    sentenceStart: 0,
    sentenceEnd: sentence.length,
    targetStart: 12,
    targetEnd: 14,
    issue: {
      id: `i-${id}`,
      quote: 'go',
      start: 12,
      end: 14,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
  }
  return {
    ...base,
    ...overrides,
    issue: { ...base.issue, ...overrides.issue }
  }
}

const event1 = issueEvent('e1')
const event2 = issueEvent('e2', {
  filedAt: '2026-11-17T04:00:00.000Z',
  sentence: second,
  sentenceEnd: second.length,
  targetStart: 13,
  targetEnd: 16,
  issue: {
    id: 'i-e2',
    quote: 'ask',
    start: 13,
    end: 16,
    category: '时态',
    suggestedFix: 'asked',
    explanationL1: '整段在讲昨天。'
  }
})

interface TimerHandle {
  handle: number
  ms: number
  callback: () => void
  cleared: boolean
}

function fakeProvider(): {
  provider: DrillProvider
  generation: unknown[]
  judgements: unknown[]
  judgeCalls: DrillStreamInput[]
} {
  const generation: unknown[] = []
  const judgements: unknown[] = []
  const judgeCalls: DrillStreamInput[] = []
  return {
    generation,
    judgements,
    judgeCalls,
    provider: {
      generate() {
        const next = generation.shift()
        return Promise.resolve(
          (next as { exercises: { sourceEventId: string; instructionL1: string }[] }) ?? {
            exercises: []
          }
        )
      },
      judge(input) {
        judgeCalls.push(input)
        const next = judgements.shift()
        if (next instanceof Error) return Promise.reject(next)
        if (typeof next === 'function') {
          return (next as (input: DrillStreamInput) => Promise<never>)(input)
        }
        return Promise.resolve(
          (next as { verdict: 'solved'; noteL1: string }) ?? {
            verdict: 'solved',
            noteL1: '改对了。'
          }
        )
      }
    }
  }
}

async function harness(options: { events?: JournalEvent[] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sema-drill-reads-'))
  tempDirs.push(dir)
  const store = createDrillStore(join(dir, 'profiles'), { onWarning: () => {} })
  const fake = fakeProvider()
  const generationStates: DrillGenerationState[] = []
  const judgeStates: DrillJudgeState[] = []
  let idIndex = 0
  let currentTime = baseTime
  const scheduled: TimerHandle[] = []
  let handleIndex = 0
  const timers: RunTimers = {
    now: () => currentTime.getTime(),
    setTimeout: (callback, ms) => {
      const handle = ++handleIndex
      scheduled.push({ handle, ms, callback, cleared: false })
      return handle
    },
    clearTimeout: (handle) => {
      const entry = scheduled.find((row) => row.handle === handle)
      if (entry) entry.cleared = true
    }
  }
  const context: DrillCallContext = {
    profile,
    provider: fake.provider,
    modelId: 'deepseek-chat',
    apiKey: 'sk-test',
    connectionId: 'c1',
    endpointHost: 'api.example.com',
    baseUrl: 'https://api.example.com/v1'
  }

  const service = createDrillService({
    journal: {
      read: () => Promise.resolve({ events: options.events ?? [event1, event2] })
    },
    drills: store,
    loadContext: () => Promise.resolve(context),
    log: () => Promise.resolve(),
    applyVerification: () => Promise.resolve(),
    onGenerationChanged: (state) => {
      generationStates.push(state)
    },
    onJudgeChanged: (state) => {
      judgeStates.push(state)
    },
    now: () => currentTime,
    newId: () => `s${++idIndex}`,
    timers
  })

  return {
    dir,
    store,
    service,
    fake,
    generationStates,
    judgeStates,
    setTime: (iso: string) => {
      currentTime = new Date(iso)
    },
    /** Fires the run clock's timer at a given delay, ignoring cleared handles. */
    fire: (ms: number) => {
      for (const row of [...scheduled]) {
        if (row.ms === ms && !row.cleared) row.callback()
      }
    }
  }
}

type Harness = Awaited<ReturnType<typeof harness>>

async function readyRound(current: Harness, length: DrillLength = 6) {
  current.fake.generation.push({
    exercises: [
      { sourceEventId: 'e1', instructionL1: '这一处的时态要一致。' },
      { sourceEventId: 'e2', instructionL1: '这一处的时态要一致。' }
    ]
  })
  await current.service.start({ profileId: 'p1', scope: { mode: 'all' }, length })
  await vi.waitFor(() => {
    expect(current.generationStates.some((state) => state.status === 'ready')).toBe(true)
  })
  return current.generationStates.find((state) => state.status === 'ready')!
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('drill read getters', () => {
  it('returns the live generation state by profile and null before start', async () => {
    const current = await harness()
    expect(current.service.generationState('p1')).toBeNull()

    const started = await current.service.start({
      profileId: 'p1',
      scope: { mode: 'all' },
      length: 6
    })
    expect(current.service.generationState('p1')).toMatchObject({
      runId: started.runId,
      profileId: 'p1'
    })
    expect(current.service.generationState('p2')).toBeNull()
    await vi.waitFor(() => {
      expect(current.generationStates.some((state) => state.status === 'empty')).toBe(true)
    })
    expect(current.service.generationState('p1')?.status).toBe('empty')
  })

  it('reads the live round with exercises and recorded attempts by session and by profile', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    const sessionId = ready.sessionId!

    const judged = await current.service.judge({
      profileId: 'p1',
      sessionId,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j1'
    })
    expect(judged.status).toBe('judged')
    await current.service.skip({
      profileId: 'p1',
      sessionId,
      sourceEventId: 'e2',
      answer: second,
      hintUsed: true
    })

    const bySession = current.service.roundState({ profileId: 'p1', sessionId })
    expect(bySession).toMatchObject({
      sessionId,
      profileId: 'p1',
      scope: { mode: 'all' },
      chosenLength: 6
    })
    expect(bySession?.exercises.map((entry) => entry.sourceEventId)).toEqual(['e1', 'e2'])
    expect(bySession?.attempts.map((entry) => entry.sourceEventId)).toEqual(['e1', 'e2'])
    expect(bySession?.attempts[0]).toMatchObject({
      status: 'judged',
      verdict: 'solved',
      answer: 'Yesterday I went to a coffee shop.'
    })
    expect(bySession?.attempts[1]).toMatchObject({
      status: 'skipped',
      verdict: null,
      hintUsed: true
    })
    expect(current.service.roundState({ profileId: 'p1' })).toEqual(bySession)

    expect(current.service.roundState({ profileId: 'p2', sessionId })).toBeNull()
    expect(current.service.roundState({ profileId: 'p1', sessionId: 'missing' })).toBeNull()

    await current.service.finish({ profileId: 'p1', sessionId })
    expect(current.service.roundState({ profileId: 'p1', sessionId })).toBeNull()
    expect(current.service.roundState({ profileId: 'p1' })).toBeNull()
  })

  it('reports the round start time and judge run id, and drops the run id after a retry settles', async () => {
    const current = await harness()
    current.setTime('2026-11-19T09:00:00.000Z')
    const ready = await readyRound(current)
    const sessionId = ready.sessionId!
    expect(current.service.roundState({ profileId: 'p1', sessionId })?.startedAt).toBe(
      '2026-11-19T09:00:00.000Z'
    )
    expect(current.service.roundState({ profileId: 'p1', sessionId })?.judgeRunId).toBeNull()

    let resolveJudge!: (value: DrillJudgement) => void
    current.fake.provider.judge = (input) =>
      new Promise((resolve) => {
        current.fake.judgeCalls.push(input)
        resolveJudge = resolve
      })
    const pending = current.service.judge({
      profileId: 'p1',
      sessionId,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j-live'
    })
    expect(current.service.roundState({ profileId: 'p1', sessionId })?.judgeRunId).toBe('j-live')
    expect(current.service.roundState({ profileId: 'p1' })?.judgeRunId).toBe('j-live')
    await vi.waitFor(() => expect(current.fake.judgeCalls).toHaveLength(1))

    resolveJudge({ verdict: 'solved', noteL1: '改对了。' })
    await pending
    expect(current.service.roundState({ profileId: 'p1', sessionId })?.judgeRunId).toBeNull()
  })
})

describe('judge reads and events', () => {
  it('keeps running then judged state and broadcasts both transitions', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    let resolveJudge!: (value: DrillJudgement) => void
    current.fake.provider.judge = (input) =>
      new Promise((resolve) => {
        current.fake.judgeCalls.push(input)
        resolveJudge = resolve
      })

    const pending = current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j1'
    })
    expect(current.service.judgeState('j1')).toMatchObject({
      runId: 'j1',
      profileId: 'p1',
      status: 'running',
      slow: false,
      judgement: null,
      failure: null
    })
    expect(current.service.judgeState('j2')).toBeNull()
    await vi.waitFor(() => expect(current.fake.judgeCalls).toHaveLength(1))

    resolveJudge({ verdict: 'partial', noteL1: '时态还差一点。' })
    const result = await pending
    expect(result.status).toBe('judged')
    expect(current.service.judgeState('j1')).toEqual({
      runId: 'j1',
      profileId: 'p1',
      sourceEventId: 'e1',
      status: 'judged',
      slow: false,
      judgement: { verdict: 'partial', noteL1: '时态还差一点。' },
      failure: null
    })
    expect(current.judgeStates.map((state) => state.status)).toEqual(['running', 'judged'])
  })

  it('broadcasts the slow transition and keeps it in the terminal state', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    let resolveJudge!: (value: DrillJudgement) => void
    current.fake.provider.judge = () =>
      new Promise((resolve) => {
        resolveJudge = resolve
      })

    const pending = current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j-slow'
    })
    await vi.waitFor(() => expect(resolveJudge).toBeTypeOf('function'))
    current.fire(RUN_SLOW_MS)
    expect(current.service.judgeState('j-slow')?.slow).toBe(true)

    resolveJudge({ verdict: 'solved', noteL1: '改对了。' })
    await pending
    expect(current.service.judgeState('j-slow')).toMatchObject({
      status: 'judged',
      slow: true
    })
    expect(current.judgeStates.map((state) => [state.status, state.slow])).toEqual([
      ['running', false],
      ['running', true],
      ['judged', true]
    ])
  })

  it('broadcasts a cancelled state once when an in-flight judge is cancelled', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    current.fake.provider.judge = (input) =>
      new Promise((_resolve, reject) => {
        input.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      })
    const pending = current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j-cancel'
    })

    await current.service.cancelJudge({ profileId: 'p1', runId: 'j-cancel' })
    expect(current.service.judgeState('j-cancel')).toMatchObject({
      status: 'cancelled',
      judgement: null,
      failure: null
    })
    expect(await pending).toMatchObject({ status: 'cancelled' })
    expect(current.service.judgeState('j-cancel')?.status).toBe('cancelled')
    expect(current.judgeStates.map((state) => state.status)).toEqual(['running', 'cancelled'])
  })

  it('retains the failed state after a provider failure', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    current.fake.judgements.push(new TypeError('fetch failed'))

    const result = await current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j-fail'
    })
    expect(result.status).toBe('failed')
    expect(current.service.judgeState('j-fail')).toMatchObject({
      status: 'failed',
      judgement: null,
      failure: { kind: 'network' }
    })
    expect(current.judgeStates.map((state) => state.status)).toEqual(['running', 'failed'])
  })

  it('treats cancel on a settled or foreign run as a no-op', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    await current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j-settled'
    })
    const before = [...current.judgeStates]

    await current.service.cancelJudge({ profileId: 'p1', runId: 'j-settled' })
    await current.service.cancelJudge({ profileId: 'p2', runId: 'j-settled' })
    await current.service.cancelJudge({ profileId: 'p1', runId: 'j-missing' })

    expect(current.judgeStates).toEqual(before)
    expect(current.service.judgeState('j-settled')?.status).toBe('judged')
  })

  it('retains the unchanged state without a model call', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    const result = await current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: `  ${sentence}  `,
      hintUsed: false,
      runId: 'j-same'
    })
    expect(result.status).toBe('unchanged')
    expect(current.fake.judgeCalls).toHaveLength(0)
    expect(current.service.judgeState('j-same')?.status).toBe('unchanged')
    expect(current.judgeStates.map((state) => state.status)).toEqual(['running', 'unchanged'])
  })
})

describe('drill read IPC', () => {
  it('validates and forwards the narrow reads, then broadcasts judge states', async () => {
    const reads = {
      generationState: vi.fn(() => null),
      roundState: vi.fn(() => null),
      judgeState: vi.fn(() => null)
    }
    const service = {
      ...reads,
      preview: vi.fn(),
      start: vi.fn(),
      cancel: vi.fn(),
      judge: vi.fn(),
      cancelJudge: vi.fn(),
      skip: vi.fn(),
      finish: vi.fn(),
      abandon: vi.fn(),
      get: vi.fn(),
      history: vi.fn()
    } as unknown as DrillService
    electronMock.handlers.clear()
    electronMock.sent.splice(0)
    registerDrillsIpc(service)

    expect(electronMock.handlers.has(IPC.drillsGenerationState)).toBe(true)
    expect(electronMock.handlers.has(IPC.drillsRoundState)).toBe(true)
    expect(electronMock.handlers.has(IPC.drillsJudgeState)).toBe(true)

    await electronMock.handlers.get(IPC.drillsGenerationState)!({}, { profileId: 'p1' })
    expect(reads.generationState).toHaveBeenCalledWith('p1')
    await electronMock.handlers.get(IPC.drillsRoundState)!({}, { profileId: 'p1' })
    expect(reads.roundState).toHaveBeenCalledWith({ profileId: 'p1' })
    await electronMock.handlers.get(IPC.drillsRoundState)!({}, { profileId: 'p1', sessionId: 's1' })
    expect(reads.roundState).toHaveBeenLastCalledWith({ profileId: 'p1', sessionId: 's1' })
    expect(() =>
      electronMock.handlers.get(IPC.drillsRoundState)!({}, { profileId: 'p1', sessionId: 42 })
    ).toThrow()
    await electronMock.handlers.get(IPC.drillsJudgeState)!({}, 'j1')
    expect(reads.judgeState).toHaveBeenCalledWith('j1')

    const state: DrillJudgeState = {
      runId: 'j1',
      profileId: 'p1',
      sourceEventId: 'e1',
      status: 'judged',
      slow: false,
      judgement: { verdict: 'solved', noteL1: '改对了。' },
      failure: null
    }
    broadcastDrillJudge(state)
    expect(electronMock.sent).toEqual([{ channel: IPC.drillsJudgeChanged, payload: state }])
  })
})
