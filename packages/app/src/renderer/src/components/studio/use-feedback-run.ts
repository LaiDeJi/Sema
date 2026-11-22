import { useCallback, useEffect, useRef, useState } from 'react'
import type { RunState } from '@sema/shared'

export interface FeedbackRunSession {
  run: RunState | null
  /** Starts a run over the persisted working draft; the caller flushes first. */
  start: () => Promise<void>
  cancel: () => Promise<void>
}

interface LoadedRun {
  profileId: string | null
  documentId: string | null
  run: RunState | null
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
    run: null
  })
  const idsRef = useRef({ profileId, documentId })
  const settledRef = useRef<string | null>(null)
  const eventSeenRef = useRef(false)
  const onSettledRef = useRef(onSettled)

  useEffect(() => {
    idsRef.current = { profileId, documentId }
  }, [profileId, documentId])

  useEffect(() => {
    onSettledRef.current = onSettled
  }, [onSettled])

  // A different document starts from idle without a cascading setState.
  const run = loaded.profileId === profileId && loaded.documentId === documentId ? loaded.run : null

  useEffect(() => {
    return window.sema.feedback.onChanged((state) => {
      const ids = idsRef.current
      if (!ids.profileId || !ids.documentId) return
      if (state.profileId !== ids.profileId || state.documentId !== ids.documentId) return
      eventSeenRef.current = true
      setLoaded({ profileId: state.profileId, documentId: state.documentId, run: state })
    })
  }, [])

  useEffect(() => {
    eventSeenRef.current = false
    settledRef.current = null
    if (!profileId || !documentId) return

    let active = true
    void window.sema.feedback
      .state({ profileId, documentId })
      .then((state) => {
        // An event that arrived while this read was in flight is newer.
        if (!active || eventSeenRef.current) return
        setLoaded({ profileId, documentId, run: state })
      })
      .catch(() => {
        if (active) setLoaded({ profileId, documentId, run: null })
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

  const start = useCallback(async (): Promise<void> => {
    if (!profileId || !documentId) return
    try {
      const started = await window.sema.feedback.start({ profileId, documentId })
      // Main broadcasts the same transition first; a late response must not
      // overwrite a newer settled event.
      if (!eventSeenRef.current) setLoaded({ profileId, documentId, run: started })
    } catch {
      // Blocked before a run (no connection, below target): no request left, so
      // there is no failure state to show. The surface keeps its current state.
    }
  }, [documentId, profileId])

  const cancel = useCallback(async (): Promise<void> => {
    if (!run || !profileId || !documentId) return
    try {
      const cancelled = await window.sema.feedback.cancel({
        profileId,
        documentId,
        runId: run.runId
      })
      if (!eventSeenRef.current) setLoaded({ profileId, documentId, run: cancelled })
    } catch {
      // The run settled between the click and the request; the changed event
      // already carries the settled state.
    }
  }, [documentId, profileId, run])

  return { run, start, cancel }
}
