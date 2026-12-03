import { IPC, type Document, type ProfileSettings, type RunState } from '@sema/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, raw: unknown) => unknown>()
}))

const improvement = vi.hoisted(() => ({
  stream: vi.fn()
}))

const settles = vi.hoisted(() => ({
  settleFeedbackRun: vi.fn(),
  settleImprovementRun: vi.fn()
}))

const captured = vi.hoisted(() => ({
  input: null as { system: string; prompt: string } | null
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, raw: unknown) => unknown) => {
      electron.handlers.set(channel, handler)
    }
  },
  BrowserWindow: { getAllWindows: () => [] }
}))

vi.mock('./provider', () => ({
  createFeedbackProvider: () => ({ stream: vi.fn() }),
  createRevisionProvider: () => ({ stream: vi.fn() }),
  createImprovementProvider: () => ({ stream: improvement.stream })
}))

vi.mock('./settle', () => settles)

vi.mock('../llm/verification', () => ({
  createRunVerifier: () => () => Promise.resolve()
}))

import { registerFeedbackIpc } from './register-feedback'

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

const sourceText = 'Last weekend I go to a coffee shop and meet a friend.'
const topicPrompt = 'Write a 120-word argumentative essay about school service before graduation.'

const document: Document = {
  schemaVersion: 1,
  id: 'd1',
  meta: {
    title: 'School service',
    kind: 'practice',
    targetWords: 10,
    unit: 'word',
    topic: {
      key: 'topic-1',
      title: 'School service',
      prompt: topicPrompt,
      whyL1: '练习论证结构。',
      generatedAt: '2026-11-30T08:00:00.000Z'
    },
    createdAt: '2026-11-30T08:00:00.000Z',
    updatedAt: '2026-11-30T08:00:00.000Z'
  },
  working: {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: sourceText }] }]
  },
  versions: []
}

function register(): void {
  registerFeedbackIpc({
    profileStore: {
      list: () => Promise.resolve({ activeId: profile.id, profiles: [profile], warnings: [] })
    } as never,
    connectionStore: {
      load: () =>
        Promise.resolve({
          connection: {
            name: 'Mock',
            baseUrl: 'https://api.example.com',
            resolvedBaseUrl: null,
            modelId: 'mock-model',
            credentialId: 'cred-1'
          },
          warnings: []
        }),
      save: () => Promise.resolve()
    } as never,
    secretStore: { read: () => Promise.resolve(null) } as never,
    documentStore: { get: () => Promise.resolve(document) } as never,
    journalStore: {} as never,
    logWriter: { writeCall: () => Promise.resolve(), writeError: () => Promise.resolve() } as never,
    broadcastConnection: () => undefined
  })
}

describe('feedback IPC improvement prompt', () => {
  beforeEach(() => {
    captured.input = null
    improvement.stream.mockReset()
    settles.settleImprovementRun.mockReset()
  })

  it('passes document.meta.topic.prompt to the improvement request as fenced data', async () => {
    improvement.stream.mockImplementation((input: { system: string; prompt: string }) => {
      captured.input = input
      return Promise.resolve({ improvedText: sourceText, notesL1: [] })
    })
    settles.settleImprovementRun.mockResolvedValue({
      documentVersionId: 'v1',
      issueCount: null,
      filedIssueCount: 0,
      replaced: false
    })
    register()

    const start = electron.handlers.get(IPC.feedbackStart)!
    await start({}, { profileId: profile.id, documentId: 'd1', mode: 'improvement' })

    await vi.waitFor(() => expect(captured.input).not.toBeNull())
    expect(captured.input?.system).toContain('The topic assignment defines the essay requirements')
    expect(captured.input?.prompt).toContain('Topic assignment (the essay requirements)')
    expect(captured.input?.prompt).toContain(topicPrompt)
    expect(captured.input?.prompt).toContain('sema-source')

    const state = electron.handlers.get(IPC.feedbackState)!
    await vi.waitFor(async () => {
      const current = (await state(
        {},
        {
          profileId: profile.id,
          documentId: 'd1'
        }
      )) as RunState | null
      expect(current?.status).toBe('settled')
    })
    expect(settles.settleImprovementRun).toHaveBeenCalledTimes(1)
  })

  it('passes a normalized re-run reason into the prompt and the settle', async () => {
    improvement.stream.mockImplementation((input: { system: string; prompt: string }) => {
      captured.input = input
      return Promise.resolve({ improvedText: sourceText, notesL1: [] })
    })
    settles.settleImprovementRun.mockResolvedValue({
      documentVersionId: 'v1',
      issueCount: null,
      filedIssueCount: 0,
      replaced: false
    })
    register()

    const start = electron.handlers.get(IPC.feedbackStart)!
    await start(
      {},
      {
        profileId: profile.id,
        documentId: 'd1',
        mode: 'improvement',
        reason: '  更正式一些  '
      }
    )

    await vi.waitFor(() => expect(captured.input).not.toBeNull())
    expect(captured.input?.system).toContain('The learner added guidance for this re-run')
    expect(captured.input?.prompt).toContain('Learner guidance for this re-run')
    expect(captured.input?.prompt).toContain('更正式一些')
    expect(captured.input?.prompt).not.toContain('  更正式一些  ')

    await vi.waitFor(() => expect(settles.settleImprovementRun).toHaveBeenCalledTimes(1))
    expect(settles.settleImprovementRun.mock.calls[0]?.[0]).toMatchObject({
      reason: '更正式一些'
    })
  })
})
