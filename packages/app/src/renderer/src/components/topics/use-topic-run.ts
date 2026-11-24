import { useCallback, useEffect, useReducer, useRef } from 'react'
import type { TopicGenerateRequest, TopicRefinement, TopicRunState } from '@sema/shared'
import {
  initialTopicSurfaceState,
  topicSurfaceReducer,
  type TopicRunMode,
  type TopicSurfaceState
} from '../../lib/topics'

export interface TopicRunSession {
  state: TopicSurfaceState
  start: (request: TopicGenerateRequest, mode: TopicRunMode) => Promise<void>
  cancel: () => Promise<void>
  /** Main swaps in the session-only `上一批`; false when no undo is available. */
  undo: () => Promise<boolean>
  setRefinement: (refinement: TopicRefinement | null) => void
}

/**
 * Binds the topics page to main's surface-scoped run registry and durable
 * visible batch. Mounting hydrates the saved batch but never calls the model:
 * Generate is explicit. Leaving this page cancels a live run only; the last
 * settled batch and the session-only undo target remain in main.
 */
export function useTopicRun(profileId: string | null): TopicRunSession {
  const [state, dispatch] = useReducer(topicSurfaceReducer, profileId, (id) =>
    id ? { ...initialTopicSurfaceState, loading: true } : initialTopicSurfaceState
  )
  const runRef = useRef<TopicRunState | null>(null)
  const tokenRef = useRef(0)
  const disposedRef = useRef(false)
  const startingRef = useRef(false)

  const accept = useCallback((run: TopicRunState): void => {
    runRef.current = run
    dispatch({ type: 'run', run })
  }, [])

  useEffect(() => {
    disposedRef.current = false
    if (!profileId) return

    let active = true
    const unsubscribe = window.sema.topics.onChanged((run) => {
      if (run.profileId !== profileId) return
      accept(run)
    })

    // Restore the durable batch and any live run. A settled run is not applied
    // as a fresh settle: its reducer path would version a batch that already
    // came from disk.
    void Promise.allSettled([
      window.sema.topics.state({ profileId }),
      window.sema.topics.surface({ profileId })
    ]).then(([runResult, surfaceResult]) => {
      if (!active) return
      const run = runResult.status === 'fulfilled' ? runResult.value : null
      const surface =
        surfaceResult.status === 'fulfilled'
          ? surfaceResult.value
          : { batch: null, previousBatch: null }
      if (run?.status === 'running') accept(run)
      dispatch({
        type: 'restore',
        batch: surface.batch,
        previousBatch: surface.previousBatch,
        cacheSaved: surface.cacheSaved ?? true,
        run: run?.status === 'running' ? run : null
      })
    })

    return () => {
      active = false
      disposedRef.current = true
      unsubscribe()
      const run = runRef.current
      runRef.current = null
      if (run?.status === 'running') {
        void window.sema.topics.cancel({ profileId, runId: run.runId }).catch(() => {})
      }
    }
  }, [accept, profileId])

  const start = useCallback(
    async (request: TopicGenerateRequest, mode: TopicRunMode) => {
      if (!profileId) return
      // One run at a time: a second click must not retarget the live run's
      // settle mode (for example, two row rerolls in quick succession).
      if (runRef.current?.status === 'running' || startingRef.current) return
      startingRef.current = true
      const token = ++tokenRef.current
      dispatch({ type: 'start', mode })
      try {
        const run = await window.sema.topics.generate(request)
        // A newer start or a cancel owns the surface now.
        if (token !== tokenRef.current) return
        if (disposedRef.current) {
          if (run.status === 'running') {
            void window.sema.topics.cancel({ profileId, runId: run.runId }).catch(() => {})
          }
          return
        }
        accept(run)
      } catch {
        // Blocked before a run (no connection): no request left, no failure.
        if (token === tokenRef.current && !disposedRef.current) dispatch({ type: 'blocked' })
      } finally {
        startingRef.current = false
      }
    },
    [accept, profileId]
  )

  const cancel = useCallback(async (): Promise<void> => {
    const run = runRef.current
    if (!profileId || !run || run.status !== 'running') return
    tokenRef.current += 1
    try {
      accept(await window.sema.topics.cancel({ profileId, runId: run.runId }))
    } catch {
      // The run settled between the click and the request; the event carries it.
    }
  }, [accept, profileId])

  const undo = useCallback(async (): Promise<boolean> => {
    if (!profileId || !state.batch) return false
    try {
      const surface = await window.sema.topics.undo({
        profileId,
        expectedVisibleBatchId: state.batch.id
      })
      if (!surface.batch || surface.batch.id === state.batch.id) return false
      runRef.current = null
      dispatch({
        type: 'restore',
        batch: surface.batch,
        previousBatch: surface.previousBatch,
        cacheSaved: surface.cacheSaved ?? true,
        run: null
      })
      return true
    } catch {
      return false
    }
  }, [profileId, state.batch])

  return {
    state,
    start,
    cancel,
    undo,
    setRefinement: (refinement) => dispatch({ type: 'refinement', refinement })
  }
}
