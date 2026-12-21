import { isRunTerminalStatus } from '@sema/shared'

/**
 * Main-process activity registry for model-generated actions.
 *
 * Runs are process-level, not renderer- or profile-scoped: feedback, issue
 * discussion, second opinion, topics, drill generation and drill judging must
 * all survive renderer navigation and profile switches. Only an app quit may
 * drop them. This module is deliberately free of Electron imports so it can be
 * unit-tested as pure state; the native dialog lives in main/index.ts.
 *
 * Connection probes, model-list fetches and catalog backfills are not runs and
 * must never call observe().
 */

export type RunActivitySurface =
  | 'feedback'
  | 'discussion'
  | 'second-opinion'
  | 'topics'
  | 'drill-generation'
  | 'drill-judge'
  | 'shadow-judge'
  | 'model-text'

export interface RunActivityInput {
  runId: string
  surface: RunActivitySurface
  /** Shared run-status vocabulary; callers pass their engine's status value. */
  status: string
}

export interface RunActivityRecord extends RunActivityInput {
  /** Order of the last accepted observation; useful for diagnosing runs. */
  sequence: number
}

export interface RunActivity {
  observe(input: RunActivityInput): void
  count(): number
  hasActive(): boolean
  active(): readonly RunActivityRecord[]
  clear(): void
}

export function createRunActivity(): RunActivity {
  const activeRuns = new Map<string, RunActivityRecord>()
  // A settled run id stays retired: a late running event from a stale callback
  // must not resurrect it and block an otherwise safe quit.
  const settledRuns = new Set<string>()
  let sequence = 0

  return {
    observe(input) {
      const { runId } = input
      sequence += 1

      if (isRunTerminalStatus(input.status)) {
        settledRuns.add(runId)
        activeRuns.delete(runId)
        return
      }

      // Once terminal, a run id is final; ignore every later observation for it.
      if (settledRuns.has(runId)) return

      // Re-observing the same run replaces its record, leaving insertion order
      // (and one entry per run id) intact.
      activeRuns.set(runId, {
        runId,
        surface: input.surface,
        status: input.status,
        sequence
      })
    },

    count() {
      return activeRuns.size
    },

    hasActive() {
      return activeRuns.size > 0
    },

    active() {
      // A snapshot: callers cannot mutate registry state through this array.
      return [...activeRuns.values()]
    },

    clear() {
      activeRuns.clear()
      settledRuns.clear()
      sequence = 0
    }
  }
}

/** Shared registry imported by every run registration module in main. */
export const runActivity = createRunActivity()

/** One observe-and-broadcast step for a published run state. */
export function observeRun<T extends { runId: string; status: string }>(
  surface: RunActivitySurface,
  state: T,
  publish: (state: T) => void
): void {
  runActivity.observe({ runId: state.runId, surface, status: state.status })
  publish(state)
}

export type QuitDecision = 'allow' | 'warn' | 'prevent'

/**
 * Pure quit policy:
 * - no active runs: nothing can be lost, so allow the quit;
 * - override set (the user picked "Quit anyway"): allow, dropping runs; the
 *   override is one-way and is not cleared by this function;
 * - a warning dialog is already open: prevent a reentrant quit instead of
 *   stacking a second dialog;
 * - otherwise, active runs without an override: warn, meaning the caller must
 *   prevent this quit and show the native warning dialog.
 */
export function decideQuit(input: {
  activeCount: number
  override: boolean
  warningPending?: boolean
}): QuitDecision {
  if (input.override || input.activeCount <= 0) return 'allow'
  if (input.warningPending) return 'prevent'
  return 'warn'
}

/**
 * Native dialog buttons are ['Return to Sema', 'Quit anyway'].
 * Unexpected indices keep the user in Sema rather than dropping work.
 */
export function quitChoice(index: number): 'return' | 'quit' {
  return index === 1 ? 'quit' : 'return'
}
