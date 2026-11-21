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
  start: (request: TopicGenerateRequest, mode: TopicRunMode, index?: number | null) => Promise<void>
  cancel: () => Promise<void>
  undo: () => void
  setRefinement: (refinement: TopicRefinement | null) => void
}

/**
 * Binds the topics page to main's surface-scoped run registry. Entering starts
 * a run; leaving this page cancels the live one. The batch itself stays here:
 * main only ever carries the settled result, never partial candidates.
 */
export function useTopicRun(profileId: string | null): TopicRunSession {
  const [state, dispatch] = useReducer(topicSurfaceReducer, initialTopicSurfaceState)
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
    dispatch({ type: 'reset' })
    if (!profileId) return

    let active = true
    const unsubscribe = window.sema.topics.onChanged((run) => {
      if (run.profileId !== profileId) return
      accept(run)
    })

    // A StrictMode remount or hot reload may find the run it already started;
    // a settled batch from an earlier visit is deliberately not resurrected.
    void window.sema.topics
      .state({ profileId })
      .then((run) => {
        if (active && run?.status === 'running') accept(run)
      })
      .catch(() => {})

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
    async (request: TopicGenerateRequest, mode: TopicRunMode, index: number | null = null) => {
      if (!profileId) return
      // One run at a time: a second click must not retarget the live run's
      // settle mode (for example, two row rerolls in quick succession).
      if (runRef.current?.status === 'running' || startingRef.current) return
      startingRef.current = true
      const token = ++tokenRef.current
      dispatch({ type: 'start', mode, index })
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

  return {
    state,
    start,
    cancel,
    undo: () => dispatch({ type: 'undo' }),
    setRefinement: (refinement) => dispatch({ type: 'refinement', refinement })
  }
}
