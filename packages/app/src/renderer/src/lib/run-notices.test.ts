import { describe, expect, it } from 'vitest'
import type { SurfaceId } from './shell'
import {
  RUN_NOTICE_ACTION_KEYS,
  RUN_NOTICE_BODY_KEYS,
  RUN_NOTICE_TITLE_KEYS,
  createRunNoticeTracker,
  isRunCancellation,
  isRunTerminal,
  ownerSurface,
  runKey
} from './run-notices'

describe('off-surface run completion notices', () => {
  const here = (
    surface: SurfaceId,
    profileId: string
  ): { surface: SurfaceId; profileId: string } => ({
    surface,
    profileId
  })

  it('keys a run by profile id and run id', () => {
    expect(runKey({ profileId: 'p1', runId: 'r1' })).not.toBe(
      runKey({ profileId: 'p2', runId: 'r1' })
    )
    expect(runKey({ profileId: 'p1', runId: 'r1' })).not.toBe(
      runKey({ profileId: 'p1', runId: 'r2' })
    )
  })

  it('maps every run kind back to the surface that owns it', () => {
    expect(ownerSurface('feedback')).toBe('writing')
    expect(ownerSurface('discussion')).toBe('writing')
    expect(ownerSurface('second-opinion')).toBe('journal')
    expect(ownerSurface('topics')).toBe('topics')
    expect(ownerSurface('drill-generation')).toBe('drills')
    expect(ownerSurface('drill-judge')).toBe('drills')
  })

  it('recognises terminal outcomes without treating a cancel as one', () => {
    expect(isRunTerminal('running')).toBe(false)
    expect(isRunTerminal('settled')).toBe(true)
    expect(isRunTerminal('settled-empty')).toBe(true)
    expect(isRunTerminal('failed')).toBe(true)
    expect(isRunTerminal('ready')).toBe(true)
    expect(isRunTerminal('empty')).toBe(true)
    expect(isRunTerminal('judged')).toBe(true)
    expect(isRunTerminal('unchanged')).toBe(true)
    expect(isRunCancellation('cancelled')).toBe(true)
    expect(isRunTerminal('cancelled')).toBe(false)
  })

  it('does not notify while a run is live', () => {
    const tracker = createRunNoticeTracker()
    expect(
      tracker.observe(
        { profileId: 'p1', runId: 'r1', kind: 'feedback', status: 'running' },
        here('journal', 'p1')
      )
    ).toBeNull()
  })

  it('notifies exactly once when a run settles off-surface', () => {
    const tracker = createRunNoticeTracker()
    const running = { profileId: 'p1', runId: 'r1', kind: 'feedback' as const, status: 'running' }
    tracker.observe(running, here('journal', 'p1'))
    const settled = { ...running, status: 'settled' }
    const notice = tracker.observe(settled, here('journal', 'p1'))
    expect(notice).toEqual({
      id: runKey(running),
      runId: 'r1',
      kind: 'feedback',
      profileId: 'p1',
      surface: 'writing',
      outcome: 'success'
    })
    expect(tracker.observe(settled, here('journal', 'p1'))).toBeNull()
  })

  it('does not notify when the owning surface is in the foreground', () => {
    const tracker = createRunNoticeTracker()
    tracker.observe(
      { profileId: 'p1', runId: 'r1', kind: 'topics', status: 'running' },
      here('topics', 'p1')
    )
    expect(
      tracker.observe(
        { profileId: 'p1', runId: 'r1', kind: 'topics', status: 'settled' },
        here('topics', 'p1')
      )
    ).toBeNull()
  })

  it('marks a foreground settle fresh without emitting a notice', () => {
    const tracker = createRunNoticeTracker()
    tracker.observe(
      { profileId: 'p1', runId: 'r1', kind: 'feedback', status: 'running' },
      here('writing', 'p1')
    )
    const settled = {
      profileId: 'p1',
      runId: 'r1',
      kind: 'feedback' as const,
      status: 'settled-empty'
    }
    expect(tracker.observeOutcome(settled, here('writing', 'p1'))).toEqual({
      notice: null,
      freshSettle: true
    })
    expect(tracker.observeOutcome(settled, here('writing', 'p1')).freshSettle).toBe(false)
  })

  it('does not mark a rehydrated terminal state fresh', () => {
    const tracker = createRunNoticeTracker()
    expect(
      tracker.observeOutcome(
        { profileId: 'p1', runId: 'r1', kind: 'feedback', status: 'settled' },
        here('writing', 'p1')
      ).freshSettle
    ).toBe(false)
  })

  it('does not notify for an explicit cancellation', () => {
    const tracker = createRunNoticeTracker()
    tracker.observe(
      { profileId: 'p1', runId: 'r1', kind: 'drill-generation', status: 'running' },
      here('journal', 'p1')
    )
    expect(
      tracker.observe(
        { profileId: 'p1', runId: 'r1', kind: 'drill-generation', status: 'cancelled' },
        here('journal', 'p1')
      )
    ).toBeNull()
  })

  it('notifies with a failure outcome and a failure-specific body', () => {
    const tracker = createRunNoticeTracker()
    const running = { profileId: 'p1', runId: 'r1', kind: 'topics' as const, status: 'running' }
    tracker.observe(running, here('writing', 'p1'))
    const notice = tracker.observe(
      { ...running, status: 'failed', failure: { kind: 'auth' } },
      here('writing', 'p1')
    )
    expect(notice?.outcome).toBe('failure')
    expect(RUN_NOTICE_BODY_KEYS[notice!.kind][notice!.outcome]).toBe('runNotice.topicsFailed')
  })

  it('marks a session-only topic batch so the notice does not claim it was saved', () => {
    const tracker = createRunNoticeTracker()
    tracker.observe(
      { profileId: 'p1', runId: 'r1', kind: 'topics', status: 'running' },
      here('writing', 'p1')
    )
    const notice = tracker.observe(
      { profileId: 'p1', runId: 'r1', kind: 'topics', status: 'settled', sessionOnly: true },
      here('writing', 'p1')
    )
    expect(notice?.sessionOnly).toBe(true)
  })

  it('does not notify for a terminal state rehydrated on remount', () => {
    const tracker = createRunNoticeTracker()
    expect(
      tracker.observe(
        { profileId: 'p1', runId: 'r1', kind: 'feedback', status: 'settled' },
        here('journal', 'p1')
      )
    ).toBeNull()
  })

  it('keeps a run attached to its original profile across a profile switch', () => {
    const tracker = createRunNoticeTracker()
    tracker.observe(
      { profileId: 'p1', runId: 'r1', kind: 'feedback', status: 'running' },
      here('writing', 'p1')
    )
    // The user switches to p2 while p1's run is still in flight; a settle for
    // p1 must still notify, even though writing is the foreground surface.
    const notice = tracker.observe(
      { profileId: 'p1', runId: 'r1', kind: 'feedback', status: 'settled' },
      here('writing', 'p2')
    )
    expect(notice?.profileId).toBe('p1')
    expect(notice?.surface).toBe('writing')
  })

  it('lets a new run with the same id after a settle notify again', () => {
    const tracker = createRunNoticeTracker()
    const first = { profileId: 'p1', runId: 'r1', kind: 'topics' as const }
    tracker.observe({ ...first, status: 'running' }, here('writing', 'p1'))
    tracker.observe({ ...first, status: 'settled' }, here('writing', 'p1'))
    tracker.forget(runKey(first))
    tracker.observe({ ...first, status: 'running' }, here('writing', 'p1'))
    expect(tracker.observe({ ...first, status: 'settled' }, here('writing', 'p1'))).not.toBeNull()
  })

  it('has copy keys for every kind and outcome', () => {
    for (const kind of [
      'feedback',
      'improvement',
      'discussion',
      'second-opinion',
      'topics',
      'drill-generation',
      'drill-judge'
    ] as const) {
      expect(RUN_NOTICE_TITLE_KEYS[kind]).toMatch(/^runNotice\./)
      expect(RUN_NOTICE_ACTION_KEYS[kind]).toMatch(/^runNotice\./)
      expect(RUN_NOTICE_BODY_KEYS[kind].success).toMatch(/^runNotice\./)
      expect(RUN_NOTICE_BODY_KEYS[kind].failure).toMatch(/^runNotice\./)
    }
  })
})
