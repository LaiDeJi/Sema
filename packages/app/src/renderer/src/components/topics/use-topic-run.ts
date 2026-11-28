import { useCallback, useEffect, useReducer, useRef } from 'react'
import {
  isTopicSettled,
  type TopicGenerateRequest,
  type TopicRefinement,
  type TopicRunState
} from '@sema/shared'
import { clearTopicRunView, readTopicRunView, rememberTopicRunView } from '../../lib/topic-run-view'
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
 * Binds the topics page to main's app-lifetime run registry and durable
 * visible batch. Mounting hydrates both the running and settled state but
 * never calls the model: Generate is explicit. Leaving the page only
 * unsubscribes; only the surface's explicit `取消` calls main's cancel.
 */
export function useTopicRun(profileId: string | null): TopicRunSession {
  const [state, dispatch] = useReducer(topicSurfaceReducer, profileId, (id) =>
    id ? { ...initialTopicSurfaceState, loading: true } : initialTopicSurfaceState
  )
  const runRef = useRef<TopicRunState | null>(null)
  const profileIdRef = useRef(profileId)
  const eventSeenRef = useRef(false)
  const startingRef = useRef(false)
  const tokenRef = useRef(0)

  useEffect(() => {
    profileIdRef.current = profileId
  }, [profileId])

  const accept = useCallback((run: TopicRunState): void => {
    if (run.profileId !== profileIdRef.current) return
    // A broadcast is newer than any `state` read still in flight.
    eventSeenRef.current = true
    runRef.current = run
    dispatch({ type: 'run', run })
    if (isTopicSettled(run.status) || run.status === 'cancelled' || run.status === 'failed') {
      clearTopicRunView(run.profileId)
    }
  }, [])

  useEffect(() => {
    if (!profileId) {
      runRef.current = null
      return
    }

    let active = true
    eventSeenRef.current = false
    const unsubscribe = window.sema.topics.onChanged((run) => {
      if (run.profileId !== profileId) return
      accept(run)
    })

    // Restore the durable batch AND the live or settled run. A settled run is
    // restored as-is, not applied as a fresh settle. The eventSeen guard keeps
    // an in-flight read from overwriting a newer broadcast settle.
    const savedView = readTopicRunView(profileId)
    void Promise.allSettled([
      window.sema.topics.state({ profileId }),
      window.sema.topics.surface({ profileId })
    ]).then(([runResult, surfaceResult]) => {
      if (!active) return
      if (eventSeenRef.current) {
        // The event already carried the authoritative state; only the local
        // reroll mode and refinement were not in it.
        if (savedView) dispatch({ type: 'view', ...savedView })
        return
      }
      const run = runResult.status === 'fulfilled' ? runResult.value : null
      const surface =
        surfaceResult.status === 'fulfilled'
          ? surfaceResult.value
          : { batch: null, previousBatch: null }
      runRef.current = run
      dispatch({
        type: 'restore',
        batch: surface.batch,
        previousBatch: surface.previousBatch,
        cacheSaved: surface.cacheSaved ?? true,
        run,
        ...(savedView ?? {})
      })
    })

    return () => {
      active = false
      unsubscribe()
      // No cancel here: navigation and profile switches never end a run.
    }
  }, [accept, profileId])

  const start = useCallback(
    async (request: TopicGenerateRequest, mode: TopicRunMode) => {
      const id = profileIdRef.current
      if (!id || !profileId) return
      // One run at a time: a second click must not retarget the live run's
      // settle mode (for example, two row rerolls in quick succession).
      if (runRef.current?.status === 'running' || startingRef.current) return
      startingRef.current = true
      const token = ++tokenRef.current
      eventSeenRef.current = false
      dispatch({ type: 'start', mode })
      rememberTopicRunView(id, { mode, refinement: state.refinement })
      try {
        const run = await window.sema.topics.generate(request)
        // A newer start or a profile switch owns the surface now; this run
        // still belongs to main and is never cancelled here.
        if (token !== tokenRef.current || profileIdRef.current !== id) return
        accept(run)
      } catch {
        // Blocked before a run (no connection): no request left, no failure.
        if (profileIdRef.current === id) dispatch({ type: 'blocked' })
      } finally {
        startingRef.current = false
      }
    },
    [accept, profileId, state.refinement]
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
      clearTopicRunView(profileId)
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
