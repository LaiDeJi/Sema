import { describe, expect, it } from 'vitest'
import { RUN_HARD_CAP_MS, RUN_SLOW_MS, RUN_ZERO_BYTES_MS } from '@sema/shared'
import { createRunTimers, type RunTimers } from './run-timers'

function fakeClock() {
  let time = 0
  let nextId = 1
  const timers = new Map<number, { at: number; run: () => void }>()
  const api: RunTimers = {
    now: () => time,
    setTimeout: (run, ms) => {
      const id = nextId++
      timers.set(id, { at: time + ms, run })
      return id
    },
    clearTimeout: (handle) => {
      timers.delete(handle as number)
    }
  }
  return {
    timers: api,
    advance(ms: number) {
      const target = time + ms
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((left, right) => left[1].at - right[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        time = due[1].at
        due[1].run()
      }
      time = target
    }
  }
}

function harness() {
  const clock = fakeClock()
  const events: string[] = []
  let inactive = false
  const set = createRunTimers(clock.timers, {
    onSlow: () => events.push('slow'),
    onTimeout: (reason) => events.push(`timeout:${reason}`),
    inactive: () => inactive
  })
  return { clock, events, set, stop: () => (inactive = true) }
}

describe('shared run timers', () => {
  it('reports the slow line once and times out after 45 s with no bytes', () => {
    const h = harness()
    h.set.start()
    h.clock.advance(RUN_SLOW_MS)
    h.clock.advance(10_000)
    expect(h.events).toEqual(['slow'])
    h.clock.advance(RUN_ZERO_BYTES_MS)
    expect(h.events).toEqual(['slow', 'timeout:zero-bytes'])
  })

  it('resets the zero-bytes window when a byte arrives', () => {
    const h = harness()
    h.set.start()
    h.clock.advance(40_000)
    h.set.bytes()
    h.clock.advance(40_000)
    expect(h.events).toEqual(['slow'])
    h.clock.advance(5_000)
    expect(h.events).toEqual(['slow', 'timeout:zero-bytes'])
  })

  it('hits the hard cap even while bytes keep arriving', () => {
    const h = harness()
    h.set.start()
    for (let second = 0; second < RUN_HARD_CAP_MS / 10_000; second += 1) {
      h.clock.advance(10_000)
      h.set.bytes()
    }
    expect(h.events).toEqual(['slow', 'timeout:hard-cap'])
  })

  it('never fires after stop or once the run is inactive', () => {
    const h = harness()
    h.set.start()
    h.set.stop()
    h.clock.advance(200_000)
    expect(h.events).toEqual([])

    const second = harness()
    second.stop()
    second.set.start()
    second.clock.advance(200_000)
    expect(second.events).toEqual([])
  })
})
