import { describe, expect, it } from 'vitest'
import {
  MODEL_TEXT_MAX_CHARS,
  type ModelText,
  type ModelTextOutput,
  type ModelTextRunState
} from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import type { RunTimers } from '../llm/run-timers'
import {
  createModelTextController,
  type ModelTextProvider,
  type ModelTextSnapshot
} from './run-controller'

const longText = Array.from({ length: 80 }, (_, index) => `Sentence number ${index} here.`).join(
  ' '
)

function fakeTimers(): RunTimers {
  return {
    now: () => 0,
    setTimeout: () => 0,
    clearTimeout: () => {}
  }
}

function startInput(h: ReturnType<typeof harnessEnv>) {
  return {
    profileId: 'p1',
    topicKey: 'topic-1',
    loadSnapshot: h.loadSnapshot
  }
}

function harnessEnv(
  output?: ModelTextOutput,
  options?: { snapshotPatch?: Partial<ModelTextSnapshot>; holdSave?: () => Promise<void> }
) {
  const saved: ModelText[] = []
  const states: ModelTextRunState[] = []
  const logs: LogRecord[] = []
  let providerCalls = 0
  let pending: ((output: ModelTextOutput) => void) | null = null
  const provider: ModelTextProvider = {
    stream: () =>
      new Promise<ModelTextOutput>((resolve) => {
        providerCalls += 1
        pending = resolve
        if (output) resolve(output)
      })
  }
  const snapshot: ModelTextSnapshot = {
    profileId: 'p1',
    topicKey: 'topic-1',
    basis: { l1: 'zh-Hans', targetLanguage: 'en', unit: 'word', targetWords: 100 },
    topic: {
      key: 'topic-1',
      title: 'Email',
      prompt: 'Write an email.',
      whyL1: '',
      generatedAt: '2026-12-21T00:00:00.000Z'
    },
    goalLevel: { framework: 'cefr', level: 'B2' },
    modelId: 'mock-model',
    apiKey: null,
    connectionId: 'cred-1',
    endpointHost: 'example.test',
    baseUrl: 'https://example.test/v1',
    prompt: { system: 'sys', prompt: 'user', version: '2026-12-21.2' },
    provider,
    ...(options?.snapshotPatch ?? {})
  }
  const controller = createModelTextController({
    log: (record) => {
      logs.push(record)
      return Promise.resolve()
    },
    applyVerification: () => Promise.resolve(),
    saveModel: async (_snapshot, model) => {
      saved.push(model)
      await options?.holdSave?.()
    },
    onChanged: (state) => states.push(state),
    timers: fakeTimers(),
    newRunId: () => 'run-1',
    now: () => '2026-12-21T01:00:00.000Z'
  })
  return {
    controller,
    saved,
    states,
    logs,
    loadSnapshot: () => Promise.resolve(snapshot),
    get providerCalls() {
      return providerCalls
    },
    resolveOutput(next: ModelTextOutput) {
      pending?.(next)
    }
  }
}

describe('model text run controller', () => {
  it('settles once, stores the model with provenance, and never renders partials', async () => {
    const h = harnessEnv()
    const started = h.controller.start(startInput(h))
    const running = await started
    expect(running.status).toBe('running')
    expect(running.model).toBeNull()

    h.resolveOutput({
      modelText: longText,
      notesL1: [
        '「Sentence number 9 here.」is late.',
        '「Sentence number 2 here.」is early.',
        '「This phrase never occurs in the model text at all.」is invented.'
      ]
    })
    const settled = await h.controller.waitFor({ profileId: 'p1', topicKey: 'topic-1' })
    expect(settled?.status).toBe('settled')
    expect(h.saved).toHaveLength(1)
    expect(h.saved[0]?.model).toBe('mock-model')
    expect(h.saved[0]?.notesWithheld).toBe(1)
    expect(h.saved[0]?.notesL1[0]).toContain('early')
    expect(h.saved[0]?.notesL1).toHaveLength(2)
    // Every published state before the settle carries no model text.
    expect(h.states.slice(0, -1).every((state) => state.model === null)).toBe(true)
  })

  it('returns the live run unchanged for a second start on the same topic', async () => {
    const h = harnessEnv()
    const first = await h.controller.start(startInput(h))
    const second = await h.controller.start(startInput(h))
    expect(second.runId).toBe(first.runId)
    expect(h.providerCalls).toBe(1)
    h.resolveOutput({ modelText: longText, notesL1: [] })
    await h.controller.waitFor({ profileId: 'p1', topicKey: 'topic-1' })
  })

  it('cancel writes nothing and keeps the previous stored model', async () => {
    const h = harnessEnv()
    await h.controller.start(startInput(h))
    const cancelled = await h.controller.cancel({
      profileId: 'p1',
      topicKey: 'topic-1',
      runId: 'run-1'
    })
    expect(cancelled.status).toBe('cancelled')
    expect(h.saved).toEqual([])
  })

  it('rejects a completion that is far below the topic target', async () => {
    const h = harnessEnv({ modelText: 'Too short.', notesL1: [] })
    await h.controller.start(startInput(h))
    const settled = await h.controller.waitFor({ profileId: 'p1', topicKey: 'topic-1' })
    expect(settled?.status).toBe('failed')
    expect(settled?.failure?.kind).toBe('invalid')
    expect(h.saved).toEqual([])
  })

  it('rejects a model text exactly at its cap at finalize (ADR-0006)', async () => {
    const h = harnessEnv({ modelText: 'a'.repeat(MODEL_TEXT_MAX_CHARS), notesL1: [] })
    await h.controller.start(startInput(h))
    const settled = await h.controller.waitFor({ profileId: 'p1', topicKey: 'topic-1' })
    expect(settled?.status).toBe('failed')
    expect(settled?.failure?.kind).toBe('invalid')
    expect(h.saved).toEqual([])
  })

  it('stamps snapshot guidance onto run state for a faithful retry', async () => {
    const h = harnessEnv(undefined, { snapshotPatch: { guidance: '更正式一些' } })
    const running = await h.controller.start(startInput(h))
    expect(running.guidance).toBe('更正式一些')
    h.resolveOutput({ modelText: longText, notesL1: [] })
    const settled = await h.controller.waitFor({ profileId: 'p1', topicKey: 'topic-1' })
    expect(settled?.status).toBe('settled')
    expect(h.saved[0]?.guidance).toBe('更正式一些')
  })

  it('publishes settling during the store and refuses cancel there', async () => {
    let releaseSave!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseSave = resolve
    })
    const h = harnessEnv({ modelText: longText, notesL1: [] }, { holdSave: () => gate })
    await h.controller.start(startInput(h))
    // Wait until the provider answer is being stored.
    for (let i = 0; i < 50 && !h.saved.length; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1))
    }
    expect(h.saved).toHaveLength(1)
    expect(h.states.some((state) => state.settling === true)).toBe(true)
    const during = await h.controller.cancel({
      profileId: 'p1',
      topicKey: 'topic-1',
      runId: 'run-1'
    })
    expect(during.status).toBe('running')
    expect(during.settling).toBe(true)
    releaseSave()
    const settled = await h.controller.waitFor({ profileId: 'p1', topicKey: 'topic-1' })
    expect(settled?.status).toBe('settled')
    expect(settled?.settling).toBe(false)
  })

  it('a stale cancel for another run id is a no-op', async () => {
    const h = harnessEnv()
    await h.controller.start(startInput(h))
    const state = await h.controller.cancel({
      profileId: 'p1',
      topicKey: 'topic-1',
      runId: 'older-run'
    })
    expect(state.status).toBe('running')
    h.resolveOutput({ modelText: longText, notesL1: [] })
    const settled = await h.controller.waitFor({ profileId: 'p1', topicKey: 'topic-1' })
    expect(settled?.status).toBe('settled')
  })
})
