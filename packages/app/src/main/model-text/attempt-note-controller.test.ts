import { describe, expect, it } from 'vitest'
import { MODEL_NOTE_MAX_CHARS, type ModelTextAttemptNoteState } from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import type { RunTimers } from '../llm/run-timers'
import {
  createModelAttemptNoteController,
  type ModelAttemptNoteProvider,
  type ModelAttemptNoteSnapshot
} from './attempt-note-controller'

function fakeTimers(): RunTimers {
  return {
    now: () => 0,
    setTimeout: () => 0,
    clearTimeout: () => {}
  }
}

function harness(noteL1: string) {
  const states: ModelTextAttemptNoteState[] = []
  const logs: LogRecord[] = []
  const provider: ModelAttemptNoteProvider = {
    stream: () => Promise.resolve({ noteL1 })
  }
  const snapshot: ModelAttemptNoteSnapshot = {
    profileId: 'p1',
    topicKey: 'topic-1',
    attemptUnits: 42,
    modelId: 'mock-model',
    apiKey: null,
    connectionId: 'cred-1',
    endpointHost: 'example.test',
    baseUrl: 'https://example.test/v1',
    prompt: { system: 'sys', prompt: 'user', version: '2026-12-21.2' },
    provider
  }
  const controller = createModelAttemptNoteController({
    loadSnapshot: () => Promise.resolve(snapshot),
    log: (record) => {
      logs.push(record)
      return Promise.resolve()
    },
    onChanged: (state) => states.push(state),
    timers: fakeTimers()
  })
  return { controller, states, logs }
}

const input = { profileId: 'p1', topicKey: 'topic-1', attempt: 'My attempt.', runId: 'note-1' }

describe('model attempt note controller', () => {
  it('settles once as noted with the one short note', async () => {
    const h = harness('注意开头的时间表达。')
    const running = await h.controller.start(input)
    expect(running.status).toBe('running')
    const settled = await h.controller.waitFor('note-1')
    expect(settled?.status).toBe('noted')
    expect(settled?.note?.noteL1).toBe('注意开头的时间表达。')
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]?.feature).toBe('model-attempt-note')
  })

  it('rejects a note exactly at its cap at finalize (ADR-0006)', async () => {
    const h = harness('a'.repeat(MODEL_NOTE_MAX_CHARS))
    await h.controller.start(input)
    const settled = await h.controller.waitFor('note-1')
    expect(settled?.status).toBe('failed')
    expect(settled?.failure?.kind).toBe('invalid')
    expect(settled?.note).toBeNull()
  })

  it('a cancel after settle keeps the noted outcome', async () => {
    const h = harness('注意开头的时间表达。')
    await h.controller.start(input)
    await h.controller.waitFor('note-1')
    const after = await h.controller.cancel({ runId: 'note-1' })
    expect(after.status).toBe('noted')
  })
})
