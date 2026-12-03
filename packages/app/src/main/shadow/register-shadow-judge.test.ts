import { IPC, type Document, type ProfileSettings, type ShadowJudgeState } from '@sema/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, raw: unknown) => unknown>()
}))

const shadow = vi.hoisted(() => ({
  stream: vi.fn()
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
  createShadowJudgeProvider: () => ({ stream: shadow.stream })
}))

vi.mock('../llm/verification', () => ({
  createRunVerifier: () => () => Promise.resolve()
}))

import { registerShadowJudgeIpc } from './register-shadow-judge'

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

const source = Array.from({ length: 100 }, (_, index) => `word${index}`).join(' ')
const completeImprovement = {
  text: source,
  notesL1: [],
  goalLevel: { framework: 'cefr' as const, level: 'B1' }
}

const document: Document = {
  schemaVersion: 1,
  id: 'd1',
  meta: {
    title: 'A Late Latte',
    kind: 'free',
    targetWords: 20,
    unit: 'word',
    createdAt: '2026-12-03T08:00:00.000Z',
    updatedAt: '2026-12-03T08:00:00.000Z'
  },
  working: {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: source }] }]
  },
  versions: [
    {
      id: 'v-improvement',
      documentId: 'd1',
      reviewedAt: '2026-12-03T08:10:00.000Z',
      mode: 'improvement',
      text: source,
      issues: [],
      wordCount: 100,
      model: 'mock-model',
      elapsedMs: 900,
      improvement: completeImprovement
    },
    {
      id: 'v-correctness',
      documentId: 'd1',
      reviewedAt: '2026-12-03T08:10:00.000Z',
      text: source,
      issues: [],
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 100,
      model: 'mock-model',
      elapsedMs: 900
    }
  ]
}

let activeDocument: Document = document
let activeProfile: ProfileSettings = profile
const calls: unknown[] = []
const errors: unknown[] = []

function register(): void {
  registerShadowJudgeIpc({
    profileStore: {
      list: () =>
        Promise.resolve({ activeId: activeProfile.id, profiles: [activeProfile], warnings: [] })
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
    documentStore: { get: () => Promise.resolve(activeDocument) } as never,
    logWriter: {
      writeCall: (record: unknown) => {
        calls.push(record)
        return Promise.resolve()
      },
      writeError: (record: unknown) => {
        errors.push(record)
        return Promise.resolve()
      }
    } as never,
    broadcastConnection: () => undefined
  })
}

beforeEach(() => {
  activeDocument = document
  activeProfile = profile
  captured.input = null
  calls.length = 0
  errors.length = 0
  shadow.stream.mockReset()
})

describe('shadow judgement IPC', () => {
  it('reads the complete improvement version and judges only the attempt', async () => {
    shadow.stream.mockImplementation((input: { system: string; prompt: string }) => {
      captured.input = input
      return Promise.resolve({
        verdict: 'closeToGoal',
        noteL1: '意思保住了，搭配还可以再稳一点。'
      })
    })
    register()

    const start = electron.handlers.get(IPC.improvementShadowJudge)!
    const started = (await start(
      {},
      {
        profileId: profile.id,
        documentId: 'd1',
        documentVersionId: 'v-improvement',
        attempt: 'Last weekend I visited a small cafe.',
        runId: 'run-1'
      }
    )) as ShadowJudgeState

    expect(started).toMatchObject({ status: 'running' })
    await vi.waitFor(() => expect(captured.input).not.toBeNull())
    expect(captured.input?.system).toContain('Judge the learner’s own goal-level version')
    expect(captured.input?.system).toContain('Never rewrite the learner’s text')
    expect(captured.input?.prompt).toContain(source)
    expect(captured.input?.prompt).toContain('Last weekend I visited a small cafe.')
    expect(captured.input?.prompt).toContain('The learner’s own version')

    const state = electron.handlers.get(IPC.improvementShadowJudgeState)!
    await vi.waitFor(async () => {
      const current = (await state({}, { runId: 'run-1' })) as { status?: string } | null
      expect(current?.status).toBe('judged')
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      profileId: 'p1',
      surface: 'feedback',
      failureKind: null,
      feature: 'shadow-judge',
      mode: 'improvement',
      inputUnits: 7
    })
    expect(errors).toEqual([])
  })

  it('judges against the version’s stored goal level, not the current profile level', async () => {
    activeProfile = { ...profile, level: { framework: 'cefr', level: 'B2' } }
    shadow.stream.mockImplementation((input: { system: string; prompt: string }) => {
      captured.input = input
      return Promise.resolve({ verdict: 'atGoal', noteL1: '已经到位。' })
    })
    register()

    const start = electron.handlers.get(IPC.improvementShadowJudge)!
    await start(
      {},
      {
        profileId: profile.id,
        documentId: 'd1',
        documentVersionId: 'v-improvement',
        attempt: 'Last weekend I visited a small cafe.',
        runId: 'run-goal'
      }
    )

    await vi.waitFor(() => expect(captured.input).not.toBeNull())
    expect(captured.input?.system).toContain('CEFR B1')
    expect(captured.input?.system).not.toContain('CEFR B2')
  })

  it('rejects a version whose exemplar is not complete without a call', async () => {
    const shortSource = Array.from({ length: 280 }, (_, index) => `word${index}`).join(' ')
    activeDocument = {
      ...document,
      versions: [
        {
          ...document.versions[0]!,
          text: shortSource,
          improvement: {
            ...completeImprovement,
            text: Array.from({ length: 38 }, (_, index) => `short${index}`).join(' ')
          }
        }
      ]
    }
    register()

    const start = electron.handlers.get(IPC.improvementShadowJudge)!
    const state = (await start(
      {},
      {
        profileId: profile.id,
        documentId: 'd1',
        documentVersionId: 'v-improvement',
        attempt: 'Last weekend I visited a small cafe.',
        runId: 'run-2'
      }
    )) as { status?: string; failure?: unknown }

    expect(state).toMatchObject({ status: 'failed', failure: { kind: 'invalid' } })
    expect(shadow.stream).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('rejects a correctness version without a call', async () => {
    register()

    const start = electron.handlers.get(IPC.improvementShadowJudge)!
    const state = (await start(
      {},
      {
        profileId: profile.id,
        documentId: 'd1',
        documentVersionId: 'v-correctness',
        attempt: 'Last weekend I visited a small cafe.',
        runId: 'run-3'
      }
    )) as { status?: string; failure?: unknown }

    expect(state).toMatchObject({ status: 'failed', failure: { kind: 'invalid' } })
    expect(shadow.stream).not.toHaveBeenCalled()
  })
})
