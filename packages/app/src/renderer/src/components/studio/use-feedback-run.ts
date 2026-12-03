import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReviewMode, RunState } from '@sema/shared'

export interface FeedbackRunSession {
  run: RunState | null
  /** False until `state` answers for the current document; focus waits on it. */
  hydrated: boolean
  /**
   * The run id that settled while this hook was mounted. A rehydrated settled
   * run is deliberately absent, so it cannot auto-open a workspace.
   */
  freshSettledRunId: string | null
  /** Starts a run over the persisted working draft; the caller flushes first. */
  start: (mode: ReviewMode, reason?: string) => Promise<void>
  cancel: () => Promise<void>
}

interface LoadedRun {
  profileId: string | null
  documentId: string | null
  run: RunState | null
  hydrated: boolean
  /** The run that settled during this mount; null for a hydrated settled run. */
  freshRunId: string | null
}

/**
 * Binds the studio to main's run registry. The registry outlives this hook, so
 * a run keeps going across navigation and profile switches; `state` rehydrates
 * on mount and `onChanged` follows every transition. Nothing here writes files
 * and nothing aggregates the journal.
 */
export function useFeedbackRun(
  profileId: string | null,
  documentId: string | null,
  onSettled?: (run: RunState) => void
): FeedbackRunSession {
  const [loaded, setLoaded] = useState<LoadedRun>({
    profileId: null,
    documentId: null,
    run: null,
    hydrated: false,
    freshRunId: null
  })
  const idsRef = useRef({ profileId, documentId })
  const settledRef = useRef<string | null>(null)
  const eventSeenRef = useRef(false)
  const onSettledRef = useRef(onSettled)
  /** Runs seen live during this mount; only these may auto-open on settle. */
  const liveRunIdsRef = useRef(new Set<string>())

  useEffect(() => {
    idsRef.current = { profileId, documentId }
  }, [profileId, documentId])

  useEffect(() => {
    onSettledRef.current = onSettled
  }, [onSettled])

  // A different document starts from idle without a cascading setState.
  const current = loaded.profileId === profileId && loaded.documentId === documentId
  const run = current ? loaded.run : null
  const hydrated = current && loaded.hydrated
  const freshSettledRunId = current ? loaded.freshRunId : null

  useEffect(() => {
    return window.sema.feedback.onChanged((state) => {
      const ids = idsRef.current
      if (!ids.profileId || !ids.documentId) return
      if (state.profileId !== ids.profileId || state.documentId !== ids.documentId) return
      eventSeenRef.current = true
      const live = state.status === 'running' || liveRunIdsRef.current.has(state.runId)
      if (state.status === 'running') liveRunIdsRef.current.add(state.runId)
      const settledFresh =
        (state.status === 'settled' || state.status === 'settled-empty') && live
          ? state.runId
          : null
      setLoaded({
        profileId: state.profileId,
        documentId: state.documentId,
        run: state,
        hydrated: true,
        freshRunId: settledFresh
      })
    })
  }, [])

  useEffect(() => {
    eventSeenRef.current = false
    settledRef.current = null
    liveRunIdsRef.current.clear()
    if (!profileId || !documentId) return

    let active = true
    void window.sema.feedback
      .state({ profileId, documentId })
      .then((state) => {
        // An event that arrived while this read was in flight is newer.
        if (!active || eventSeenRef.current) return
        // A live run read back here can still settle in this mount; a settled
        // one is rehydration and must not auto-open a workspace.
        if (state?.status === 'running') liveRunIdsRef.current.add(state.runId)
        setLoaded({ profileId, documentId, run: state, hydrated: true, freshRunId: null })
      })
      .catch(() => {
        if (active) {
          setLoaded({ profileId, documentId, run: null, hydrated: true, freshRunId: null })
        }
      })

    return () => {
      active = false
    }
  }, [profileId, documentId])

  useEffect(() => {
    if (!run) return
    if (run.status !== 'settled' && run.status !== 'settled-empty') return
    if (settledRef.current === run.runId) return
    settledRef.current = run.runId
    onSettledRef.current?.(run)
  }, [run])

  const start = useCallback(
    async (mode: ReviewMode, reason?: string): Promise<void> => {
      if (!profileId || !documentId) return
      try {
        const started = await window.sema.feedback.start({
          profileId,
          documentId,
          mode,
          ...(reason !== undefined ? { reason } : {})
        })
        // A separate run id (including an immediate reuse settle) counts as
        // fresh; a rehydrated read never passes through this path.
        liveRunIdsRef.current.add(started.runId)
        const settledFresh =
          started.status === 'settled' || started.status === 'settled-empty' ? started.runId : null
        // Main broadcasts the same transition first; a late response must not
        // overwrite a newer settled event, but it may mark that event fresh.
        setLoaded((current) => {
          if (current.profileId !== profileId || current.documentId !== documentId) {
            return current
          }
          if (eventSeenRef.current) {
            if (current.run?.runId !== started.runId) return current
            const terminal =
              current.run.status === 'settled' || current.run.status === 'settled-empty'
            return {
              ...current,
              freshRunId: terminal ? (settledFresh ?? current.run.runId) : current.freshRunId
            }
          }
          return {
            profileId,
            documentId,
            run: started,
            hydrated: true,
            freshRunId: settledFresh
          }
        })
      } catch {
        // Blocked before a run (no connection, below target): no request left, so
        // there is no failure state to show. The surface keeps its current state.
      }
    },
    [documentId, profileId]
  )

  const cancel = useCallback(async (): Promise<void> => {
    if (!run || !profileId || !documentId) return
    try {
      const cancelled = await window.sema.feedback.cancel({
        profileId,
        documentId,
        runId: run.runId
      })
      if (!eventSeenRef.current) {
        setLoaded({ profileId, documentId, run: cancelled, hydrated: true, freshRunId: null })
      }
    } catch {
      // The run settled between the click and the request; the changed event
      // already carries the settled state.
    }
  }, [documentId, profileId, run])

  return { run, hydrated, freshSettledRunId, start, cancel }
}
