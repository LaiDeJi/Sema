import { describe, expect, it } from 'vitest'
import {
  editModelAttempt,
  exitModelSession,
  modelSessionFor,
  updateModelSession
} from './model-session'

describe('model practice session', () => {
  it('keeps the latest attempt per profile + topic and survives exit', () => {
    updateModelSession('p1', 'topic-1', { stage: 'writing', attempt: 'Dear teacher' })
    const exited = exitModelSession('p1', 'topic-1')
    expect(exited.stage).toBeNull()
    expect(exited.attempt).toBe('Dear teacher')
    expect(modelSessionFor('p2', 'topic-1').attempt).toBe('')
  })

  it('editing the attempt invalidates the short note', () => {
    updateModelSession('p1', 'topic-2', {
      attempt: 'first',
      note: { noteL1: '旧提示' }
    })
    const edited = editModelAttempt('p1', 'topic-2', 'second')
    expect(edited.note).toBeNull()
    expect(edited.attempt).toBe('second')
  })

  it('a no-op edit keeps the note', () => {
    updateModelSession('p1', 'topic-3', { attempt: 'same', note: { noteL1: '提示' } })
    expect(editModelAttempt('p1', 'topic-3', 'same').note?.noteL1).toBe('提示')
  })
})
