import {
  IPC,
  TopicGenerateRequestSchema,
  type ProfileSettings,
  type TopicBatch,
  type TopicGenerateRequest,
  type TopicGenerationOutput,
  type TopicRunState,
  type TopicSurfaceSnapshot
} from '@sema/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, raw: unknown) => unknown>(),
  sent: [] as Array<{ channel: string; payload: unknown }>
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, raw: unknown) => unknown) => {
      electron.handlers.set(channel, handler)
    }
  },
  BrowserWindow: {
    getAllWindows: () => [
      {
        isDestroyed: () => false,
        webContents: {
          send: (channel: string, payload: unknown) => {
            electron.sent.push({ channel, payload })
          }
        }
      }
    ]
  }
}))

const providerMock = vi.hoisted(() => ({ generate: vi.fn() }))

vi.mock('./provider', () => ({
  createTopicsProvider: () => ({ generate: providerMock.generate })
}))

vi.mock('../llm/verification', () => ({
  createRunVerifier: () => () => Promise.resolve()
}))

import type { TopicBatchStore } from './batch-store'
import { registerTopicsIpc } from './register-topics'

const profile: ProfileSettings = {
  schemaVersion: 1,
  id: 'p3',
  name: '小周',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'A2' },
  scenarios: []
}

const batch: TopicBatch = {
  id: 'batch-1',
  createdAt: '2026-11-24T08:00:00.000Z',
  basis: {
    level: profile.level,
    l1: profile.l1,
    targetLanguage: profile.targetLanguage,
    targetVariety: 'en-US',
    targetWords: 80,
    unit: 'word',
    scenarios: [],
    topCategories: [],
    usedTopicCount: 0,
    refinement: null
  },
  candidates: [
    {
      key: 'topic-1',
      title: 'A morning at the market',
      prompt: 'Describe a morning at a busy market.',
      whyL1: '日常叙事。',
      starter: {
        text: 'I had just arrived when the rain started.',
        glossL1: '我刚到，雨就下起来了。'
      },
      targetWords: 80,
      unit: 'word'
    }
  ]
}

const generated: TopicGenerationOutput = {
  candidates: [
    {
      title: 'A walk by the river',
      prompt: 'Describe a walk by the river yesterday.',
      whyL1: '过去叙事。',
      scenarioId: null,
      starter: { text: 'The river was quiet.', glossL1: '河很安静。' }
    }
  ]
}

function fakeStore(load: TopicBatchStore['load']): {
  store: TopicBatchStore
  clear: ReturnType<typeof vi.fn>
  save: ReturnType<typeof vi.fn>
} {
  const clear = vi.fn().mockResolvedValue(undefined)
  const save = vi.fn().mockResolvedValue(undefined)
  return {
    clear,
    save,
    store: { load, clear, save }
  }
}

function register(store: TopicBatchStore): ReturnType<typeof registerTopicsIpc> {
  return registerTopicsIpc({
    connectionStore: {} as never,
    secretStore: {} as never,
    profileStore: {
      list: () => Promise.resolve({ activeId: profile.id, profiles: [profile], warnings: [] })
    } as never,
    documentStore: {} as never,
    journalReader: {} as never,
    logWriter: {} as never,
    batchStore: store,
    broadcastConnection: () => {}
  })
}

async function surface(): Promise<TopicSurfaceSnapshot> {
  const handler = electron.handlers.get(IPC.topicsSurface)!
  return (await handler({}, { profileId: profile.id })) as TopicSurfaceSnapshot
}

interface Harness {
  topics: ReturnType<typeof registerTopicsIpc>
  clear: ReturnType<typeof vi.fn>
  save: ReturnType<typeof vi.fn>
  setProfile(next: ProfileSettings): void
  start(overrides?: Partial<TopicGenerateRequest>): Promise<TopicRunState>
  state(): Promise<TopicRunState | null>
  broadcasts(): TopicRunState[]
  generateCalls(): number
  signal(): AbortSignal | null
  settle(output?: TopicGenerationOutput): void
}

/**
 * A full IPC registration with a deferred provider answer, so a settings save
 * can land between `start` and the provider's settle. The real controller,
 * batch builder, and run verifier wiring stay in place; only the network
 * provider and connection/profile lookups are stubbed.
 */
function harness(): Harness {
  let currentProfile: ProfileSettings = profile
  let capturedSignal: AbortSignal | null = null
  let resolveGeneration: (output: TopicGenerationOutput) => void = () => {}
  const { store, clear, save } = fakeStore(() => Promise.resolve(batch))

  providerMock.generate.mockReset()
  providerMock.generate.mockImplementation((input: { signal: AbortSignal }) => {
    capturedSignal = input.signal
    return new Promise<TopicGenerationOutput>((resolve) => {
      resolveGeneration = resolve
    })
  })

  const topics = registerTopicsIpc({
    connectionStore: {
      load: () =>
        Promise.resolve({
          connection: {
            credentialId: 'cred-1',
            name: 'mock',
            baseUrl: 'http://127.0.0.1:11434',
            resolvedBaseUrl: 'http://127.0.0.1:11434',
            modelId: 'mock-model'
          }
        })
    } as never,
    secretStore: { read: () => Promise.resolve(null) } as never,
    profileStore: {
      list: () =>
        Promise.resolve({
          activeId: currentProfile.id,
          profiles: [currentProfile],
          warnings: []
        })
    } as never,
    documentStore: { list: () => Promise.resolve([]) } as never,
    journalReader: { topCategories: () => Promise.resolve({ categories: [] }) },
    logWriter: {
      writeCall: () => Promise.resolve(),
      writeError: () => Promise.resolve()
    } as never,
    batchStore: store,
    broadcastConnection: () => {}
  })

  return {
    topics,
    clear,
    save,
    setProfile(next) {
      currentProfile = next
    },
    async start(overrides = {}) {
      const handler = electron.handlers.get(IPC.topicsGenerate)!
      const request = TopicGenerateRequestSchema.parse({
        profileId: profile.id,
        count: 3,
        excludeCurrentKeys: [],
        excludeTopicKeys: [],
        ...overrides
      })
      return (await handler({}, request)) as TopicRunState
    },
    async state() {
      const handler = electron.handlers.get(IPC.topicsState)!
      return (await handler({}, { profileId: profile.id })) as TopicRunState | null
    },
    broadcasts() {
      return electron.sent
        .filter((entry) => entry.channel === IPC.topicsChanged)
        .map((entry) => entry.payload as TopicRunState)
    },
    generateCalls() {
      return providerMock.generate.mock.calls.length
    },
    signal() {
      return capturedSignal
    },
    settle(output = generated) {
      resolveGeneration(output)
    }
  }
}

beforeEach(() => {
  electron.handlers.clear()
  electron.sent.length = 0
})

describe('topic surface persistence', () => {
  it('shares one cache read across concurrent first mounts', async () => {
    let release!: (batch: TopicBatch | null) => void
    const { store } = fakeStore(
      () =>
        new Promise<TopicBatch | null>((resolve) => {
          release = resolve
        })
    )
    register(store)

    const first = surface()
    const second = surface()
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    release(batch)
    const [left, right] = await Promise.all([first, second])
    expect(left.batch?.id).toBe('batch-1')
    expect(right.batch?.id).toBe('batch-1')
  })

  it('clears a saved batch only when the effective topic settings change', async () => {
    const { store, clear } = fakeStore(() => Promise.resolve(batch))
    const topics = register(store)
    expect((await surface()).batch?.id).toBe('batch-1')

    await topics.syncProfile({ ...profile, targetVariety: 'en-US' })
    expect(clear).not.toHaveBeenCalled()
    expect((await surface()).batch?.id).toBe('batch-1')

    await topics.syncProfile({ ...profile, level: { framework: 'cefr', level: 'B1' } })
    expect(clear).toHaveBeenCalledWith(profile.id)
    expect((await surface()).batch).toBeNull()
  })

  it('clears on a scenario change but not on a name or UI-language change', async () => {
    const { store, clear } = fakeStore(() => Promise.resolve(batch))
    const topics = register(store)
    await surface()

    await topics.syncProfile({ ...profile, name: 'Lin', uiLanguage: 'en' })
    expect(clear).not.toHaveBeenCalled()

    await topics.syncProfile({
      ...profile,
      scenarios: [{ kind: 'preset', id: 'daily' }]
    })
    expect(clear).toHaveBeenCalledWith(profile.id)
  })
})

describe('deferred topic-profile invalidation', () => {
  it('does not abort a live run or settle it early on a profile update', async () => {
    const test = harness()
    const started = await test.start()
    expect(started.status).toBe('running')
    expect(test.generateCalls()).toBe(1)
    const signal = test.signal()!
    expect(signal.aborted).toBe(false)

    await test.topics.syncProfile({ ...profile, level: { framework: 'cefr', level: 'B1' } })

    expect(signal.aborted).toBe(false)
    expect(test.generateCalls()).toBe(1)
    expect((await test.state())?.status).toBe('running')
    expect(test.save).not.toHaveBeenCalled()
    expect(test.broadcasts().some((state) => state.status === 'settled')).toBe(false)
    // The saved batch is cleared, but the run itself is not reset.
    expect(test.clear).toHaveBeenCalledWith(profile.id)
  })

  it('settles once on the original snapshot with a cleared surface and no durable write', async () => {
    const test = harness()
    await test.start()
    await test.topics.syncProfile({ ...profile, level: { framework: 'cefr', level: 'B1' } })
    test.settle()

    await vi.waitFor(async () => expect((await test.state())?.status).toBe('settled'))
    const settled = (await test.state())!
    expect(settled.status).toBe('settled')
    expect(settled.batch?.candidates[0]?.title).toBe('A walk by the river')
    // The settled batch stays on the run for review, but is not durable.
    expect(settled.cacheSaved).toBe(false)
    expect(test.save).not.toHaveBeenCalled()

    const terminals = test.broadcasts().filter((state) => state.status === 'settled')
    expect(terminals).toHaveLength(1)
    expect(terminals[0]?.surface?.batch).toBeNull()
    expect(terminals[0]?.surface?.previousBatch).toBeNull()
  })

  it('a late settle cannot repopulate the batch and later reads stay cleared', async () => {
    const changed: ProfileSettings = {
      ...profile,
      scenarios: [{ kind: 'preset', id: 'daily' }]
    }
    const test = harness()
    await test.start()
    await test.topics.syncProfile(changed)
    test.setProfile(changed)
    test.settle()
    await vi.waitFor(async () => expect((await test.state())?.status).toBe('settled'))

    const first = await surface()
    expect(first.batch).toBeNull()
    expect(first.previousBatch).toBeNull()
    expect(test.save).not.toHaveBeenCalled()

    // A second read re-runs syncProfile; the fake store still returns the old
    // file, but the invalidated batch must not come back.
    const second = await surface()
    expect(second.batch).toBeNull()
    expect(test.save).not.toHaveBeenCalled()
  })

  it('an explicit topics:cancel still aborts a live run', async () => {
    const test = harness()
    const started = await test.start()
    const handler = electron.handlers.get(IPC.topicsCancel)!
    const cancelled = (await handler(
      {},
      {
        profileId: profile.id,
        runId: started.runId
      }
    )) as TopicRunState

    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.batch).toBeNull()
    expect(test.signal()?.aborted).toBe(true)
    expect(test.save).not.toHaveBeenCalled()

    // A late provider answer must not settle a cancelled run.
    test.settle()
    await vi.waitFor(async () => expect((await test.state())?.status).toBe('cancelled'))
    expect(test.save).not.toHaveBeenCalled()
  })

  it('topics:undo still resets a live run deliberately', async () => {
    const test = harness()
    await test.start()
    test.settle()
    await vi.waitFor(async () => expect((await test.state())?.status).toBe('settled'))
    const visibleBatchId = (await test.state())!.batch!.id

    // A second run is live when undo restores the previous batch.
    await test.start()
    const secondSignal = test.signal()!
    expect(secondSignal.aborted).toBe(false)

    const handler = electron.handlers.get(IPC.topicsUndo)!
    const restored = (await handler(
      {},
      {
        profileId: profile.id,
        expectedVisibleBatchId: visibleBatchId
      }
    )) as TopicSurfaceSnapshot

    expect(restored.batch?.id).toBe(batch.id)
    expect(restored.previousBatch).toBeNull()
    expect(restored.cacheSaved).toBe(true)
    expect(secondSignal.aborted).toBe(true)
    expect(await test.state()).toBeNull()
  })
})
