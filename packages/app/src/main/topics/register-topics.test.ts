import { IPC, type ProfileSettings, type TopicBatch, type TopicSurfaceSnapshot } from '@sema/shared'
import { describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, raw: unknown) => unknown>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, raw: unknown) => unknown) => {
      electron.handlers.set(channel, handler)
    }
  },
  BrowserWindow: { getAllWindows: () => [] }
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

function fakeStore(load: TopicBatchStore['load']): {
  store: TopicBatchStore
  clear: ReturnType<typeof vi.fn>
} {
  const clear = vi.fn().mockResolvedValue(undefined)
  return {
    clear,
    store: {
      load,
      clear,
      save: vi.fn().mockResolvedValue(undefined)
    }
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
