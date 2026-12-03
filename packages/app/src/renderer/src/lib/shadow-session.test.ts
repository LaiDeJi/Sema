import { describe, expect, it } from 'vitest'
import {
  editShadowAttempt,
  exitShadowSession,
  shadowSessionFor,
  updateShadowSession
} from './shadow-session'

describe('shadow session state', () => {
  it('keeps only the latest attempt per improvement version', () => {
    updateShadowSession('v-latest', { stage: 'writing', attempt: 'first' })
    const next = updateShadowSession('v-latest', { attempt: 'second', stage: 'compare' })

    expect(next.attempt).toBe('second')
    expect(next.stage).toBe('compare')
    expect(shadowSessionFor('v-latest').attempt).toBe('second')
  })

  it('keys entries by version id, so another version never sees the attempt', () => {
    updateShadowSession('v-one', { stage: 'writing', attempt: 'one' })
    updateShadowSession('v-two', { stage: 'writing', attempt: 'two' })

    expect(shadowSessionFor('v-one').attempt).toBe('one')
    expect(shadowSessionFor('v-two').attempt).toBe('two')
    expect(shadowSessionFor('v-missing')).toEqual({
      stage: null,
      attempt: '',
      peekPinned: false,
      judgement: null,
      judgeRunId: null
    })
  })

  it('exit clears the activity chrome but keeps the attempt and judgement', () => {
    updateShadowSession('v-exit', {
      stage: 'compare',
      attempt: 'my version',
      peekPinned: true,
      judgement: { verdict: 'atGoal', noteL1: '已经到位。' }
    })

    const exited = exitShadowSession('v-exit')
    expect(exited).toMatchObject({
      stage: null,
      peekPinned: false,
      attempt: 'my version',
      judgement: { verdict: 'atGoal', noteL1: '已经到位。' }
    })
  })

  it('clears a stale judgement only when the attempt really changes', () => {
    updateShadowSession('v-edit', {
      stage: 'compare',
      attempt: 'old attempt',
      judgement: { verdict: 'closeToGoal', noteL1: '再稳一点。' }
    })

    expect(editShadowAttempt('v-edit', 'old attempt').judgement).not.toBeNull()
    const edited = editShadowAttempt('v-edit', 'new attempt')
    expect(edited.attempt).toBe('new attempt')
    expect(edited.judgement).toBeNull()
  })
})
