import { describe, expect, it } from 'vitest'
import {
  createRunActivity,
  decideQuit,
  quitChoice,
  runActivity,
  type RunActivitySurface
} from './activity'

const surfaces: readonly RunActivitySurface[] = [
  'feedback',
  'discussion',
  'second-opinion',
  'topics',
  'drill-generation',
  'drill-judge',
  'shadow-judge'
]

const terminalStatuses: readonly string[] = [
  'settled',
  'settled-empty',
  'cancelled',
  'failed',
  'empty',
  'ready',
  'unchanged',
  'judged'
]

describe('run activity registry', () => {
  it('counts each surface once per runId, including repeated running observations', () => {
    const activity = createRunActivity()
    surfaces.forEach((surface, index) => {
      activity.observe({ runId: `run-${index}`, surface, status: 'running' })
    })

    expect(activity.count()).toBe(surfaces.length)
    activity.observe({
      runId: 'run-0',
      surface: 'feedback',
      status: 'running'
    })
    expect(activity.count()).toBe(surfaces.length)
    expect(activity.active().map((record) => record.surface)).toEqual(surfaces)
  })

  it('counts multiple runs on the same surface separately', () => {
    const activity = createRunActivity()
    activity.observe({ runId: 'run-1', surface: 'feedback', status: 'running' })
    activity.observe({ runId: 'run-2', surface: 'feedback', status: 'running' })
    expect(activity.count()).toBe(2)
    expect(activity.hasActive()).toBe(true)
    expect(activity.active().map((record) => record.runId)).toEqual(['run-1', 'run-2'])
  })

  it('updates a live run in place for non-terminal, non-running statuses', () => {
    const activity = createRunActivity()
    activity.observe({ runId: 'run-1', surface: 'topics', status: 'running' })
    activity.observe({ runId: 'run-1', surface: 'topics', status: 'settling' })
    expect(activity.count()).toBe(1)
    expect(activity.active()[0]?.status).toBe('settling')
    expect(activity.active()[0]?.sequence).toBe(2)
  })

  it('removes a run for every terminal status', () => {
    for (const status of terminalStatuses) {
      const activity = createRunActivity()
      activity.observe({ runId: 'run-1', surface: 'feedback', status: 'running' })
      expect(activity.hasActive()).toBe(true)
      activity.observe({ runId: 'run-1', surface: 'feedback', status })
      expect(activity.count()).toBe(0)
      expect(activity.hasActive()).toBe(false)
      expect(activity.active()).toEqual([])
    }
  })

  it('does not resurrect a settled run when a late running event arrives', () => {
    const activity = createRunActivity()
    activity.observe({ runId: 'run-1', surface: 'topics', status: 'running' })
    activity.observe({ runId: 'run-1', surface: 'topics', status: 'settled' })
    activity.observe({ runId: 'run-1', surface: 'topics', status: 'running' })
    expect(activity.count()).toBe(0)
    expect(activity.hasActive()).toBe(false)
  })

  it('ignores a late cancel for a run that already settled', () => {
    const activity = createRunActivity()
    activity.observe({ runId: 'run-1', surface: 'drill-judge', status: 'running' })
    activity.observe({ runId: 'run-1', surface: 'drill-judge', status: 'judged' })
    activity.observe({ runId: 'run-1', surface: 'drill-judge', status: 'cancelled' })
    expect(activity.count()).toBe(0)
    expect(activity.active()).toEqual([])
  })

  it('never admits a call that does not observe, such as a connection probe', () => {
    const activity = createRunActivity()
    // Probes, model-list fetches and catalog backfills never call observe, so
    // they cannot appear here even while the network is busy.
    expect(activity.count()).toBe(0)
    expect(activity.hasActive()).toBe(false)
    expect(activity.active()).toEqual([])
  })

  it('returns a snapshot from active() and resets all state on clear()', () => {
    const activity = createRunActivity()
    activity.observe({ runId: 'run-1', surface: 'feedback', status: 'running' })
    const snapshot = activity.active()
    activity.observe({ runId: 'run-2', surface: 'topics', status: 'running' })
    expect(snapshot).toHaveLength(1)

    activity.clear()
    expect(activity.count()).toBe(0)
    activity.observe({ runId: 'run-1', surface: 'feedback', status: 'running' })
    expect(activity.count()).toBe(1)
  })

  it('exports a singleton registry that registration modules can import', () => {
    runActivity.clear()
    runActivity.observe({
      runId: 'singleton-run',
      surface: 'second-opinion',
      status: 'running'
    })
    expect(runActivity.hasActive()).toBe(true)
    expect(runActivity.active()[0]?.surface).toBe('second-opinion')
    runActivity.clear()
  })
})

describe('quit decision', () => {
  it('allows a quiet quit when no runs are active, with or without override', () => {
    expect(decideQuit({ activeCount: 0, override: false })).toBe('allow')
    expect(decideQuit({ activeCount: 0, override: true })).toBe('allow')
  })

  it('warns before quitting while runs are active without an override', () => {
    expect(decideQuit({ activeCount: 1, override: false })).toBe('warn')
    expect(decideQuit({ activeCount: 3, override: false })).toBe('warn')
  })

  it('allows the one-way quit-anyway override even with active runs', () => {
    expect(decideQuit({ activeCount: 2, override: true })).toBe('allow')
  })

  it('prevents a reentrant quit while a warning dialog is already open', () => {
    expect(decideQuit({ activeCount: 1, override: false, warningPending: true })).toBe('prevent')
  })
})

describe('quit choice', () => {
  it('maps Return to Sema and Quit anyway from the native button index', () => {
    expect(quitChoice(0)).toBe('return')
    expect(quitChoice(1)).toBe('quit')
  })

  it('defaults to Return to Sema for an unexpected button index', () => {
    expect(quitChoice(-1)).toBe('return')
    expect(quitChoice(2)).toBe('return')
  })
})
