import {
  RUN_HARD_CAP_MS,
  RUN_SLOW_MS,
  RUN_ZERO_BYTES_MS,
  type RunTimeoutReason
} from '@sema/shared'

/**
 * The clock seam every run engine injects in tests.
 */
export interface RunTimers {
  now(): number
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export const defaultRunTimers: RunTimers = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
}

export interface RunTimerHooks {
  /** Once at 20 s while the run is still live. */
  onSlow(): void
  /** The zero-bytes window or the hard cap expired; the run must fail. */
  onTimeout(reason: RunTimeoutReason): void
  /**
   * True once no timer may act: terminal, cancelled, or (feedback) the commit
   * has started. Checked before every callback.
   */
  inactive(): boolean
}

export interface RunTimerSet {
  /** Arms the slow line, the zero-bytes window, and the hard cap. */
  start(): void
  /** Provider activity arrived; restart the 45 s zero-bytes window. */
  bytes(): void
  /** The run reached content, failure, or cancel: clear every timer. */
  stop(): void
}

/**
 * One implementation of the shared run clock
 * (docs/design/llm-call-states.md): 20 s slow line, 45 s with zero bytes,
 * 120 s hard cap, reset on bytes, and no callback after the run is done. Every
 * surface uses this instead of its own copy, so the thresholds and the
 * cancel-after-settle rule cannot drift.
 */
export function createRunTimers(timers: RunTimers, hooks: RunTimerHooks): RunTimerSet {
  const handles = new Set<unknown>()
  let zeroTimer: unknown
  let stopped = false
  let slowReported = false

  function clearAll(): void {
    for (const handle of handles) timers.clearTimeout(handle)
    handles.clear()
    if (zeroTimer !== undefined) {
      timers.clearTimeout(zeroTimer)
      zeroTimer = undefined
    }
  }

  function arm(ms: number, callback: () => void): void {
    if (stopped) return
    const handle = timers.setTimeout(() => {
      handles.delete(handle)
      if (stopped || hooks.inactive()) return
      callback()
    }, ms)
    handles.add(handle)
  }

  function timeout(reason: RunTimeoutReason): void {
    if (stopped || hooks.inactive()) return
    hooks.onTimeout(reason)
  }

  function armZeroBytes(): void {
    if (stopped) return
    if (zeroTimer !== undefined) timers.clearTimeout(zeroTimer)
    zeroTimer = timers.setTimeout(() => {
      zeroTimer = undefined
      timeout('zero-bytes')
    }, RUN_ZERO_BYTES_MS)
  }

  return {
    start() {
      stopped = false
      slowReported = false
      arm(RUN_SLOW_MS, () => {
        if (slowReported) return
        slowReported = true
        hooks.onSlow()
      })
      armZeroBytes()
      arm(RUN_HARD_CAP_MS, () => timeout('hard-cap'))
    },
    bytes() {
      armZeroBytes()
    },
    stop() {
      stopped = true
      clearAll()
    }
  }
}
