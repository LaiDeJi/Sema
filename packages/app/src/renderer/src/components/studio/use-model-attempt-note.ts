import type { ModelTextAttemptNoteState, RunFailure } from '@sema/shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ModelPracticeSession } from '../../lib/model-session'

export interface ModelAttemptNoteHandle {
  noting: boolean
  slow: boolean
  cancelled: boolean
  /** Main refused the start because no connection exists: blocked, not failed. */
  blocked: boolean
  failure: RunFailure | null
  start: () => Promise<void>
  cancel: () => Promise<void>
  reset: () => void
}

/**
 * The typing practice's opt-in short note, bound to main's per-run state (the
 * shadow-judgement pattern). The attempt never leaves the renderer except in
 * the one request; a remount reattaches by the run id kept in the session.
 */
export function useModelAttemptNote(input: {
  profileId: string
  topicKey: string
  attempt: string
  session: ModelPracticeSession
  update: (patch: Partial<ModelPracticeSession>) => void
  onAnnounce: (message: string) => void
}): ModelAttemptNoteHandle {
  const { t } = useTranslation()
  const [slow, setSlow] = useState(false)
  const [cancelled, setCancelled] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [failure, setFailure] = useState<RunFailure | null>(null)
  const runIdRef = useRef<string | null>(input.session.noteRunId)
  const update = input.update
  const announce = input.onAnnounce

  const applyState = useCallback(
    (state: ModelTextAttemptNoteState): void => {
      if (runIdRef.current !== state.runId) return
      if (state.status === 'running') {
        setSlow(state.slow)
        return
      }
      setSlow(false)
      if (state.status === 'noted' && state.note) {
        runIdRef.current = null
        setCancelled(false)
        setBlocked(false)
        update({ note: state.note, noteRunId: null })
        announce(t('modelText.announceNoted'))
        return
      }
      if (state.status === 'failed') {
        runIdRef.current = null
        setCancelled(false)
        setBlocked(false)
        update({ noteRunId: null })
        setFailure(state.failure ?? { kind: 'invalid' })
        announce(t('modelText.announceNoteFailed'))
        return
      }
      runIdRef.current = null
      update({ noteRunId: null })
      setCancelled(true)
      announce(t('feedback.cancelled'))
    },
    [announce, t, update]
  )

  useEffect(() => {
    return window.sema.modelText.onAttemptNoteChanged(applyState)
  }, [applyState])

  useEffect(() => {
    const runId = input.session.noteRunId
    runIdRef.current = runId
    if (!runId) return
    let active = true
    void window.sema.modelText
      .attemptNoteState(runId)
      .then((state) => {
        if (!active) return
        if (state) {
          applyState(state)
          return
        }
        runIdRef.current = null
        update({ noteRunId: null })
      })
      .catch(() => {
        if (!active) return
        runIdRef.current = null
        update({ noteRunId: null })
      })
    return () => {
      active = false
    }
  }, [applyState, input.session.noteRunId, update])

  const start = useCallback(async (): Promise<void> => {
    const attempt = input.attempt.trim()
    if (!attempt || runIdRef.current !== null) return
    const runId = crypto.randomUUID()
    runIdRef.current = runId
    setFailure(null)
    setBlocked(false)
    setSlow(false)
    setCancelled(false)
    update({ noteRunId: runId, note: null })
    try {
      const state = await window.sema.modelText.attemptNote({
        profileId: input.profileId,
        topicKey: input.topicKey,
        attempt,
        runId
      })
      applyState(state)
    } catch (error) {
      if (runIdRef.current !== runId) return
      runIdRef.current = null
      update({ noteRunId: null })
      if ((error as Error).message.includes('connection-missing')) {
        setBlocked(true)
        return
      }
      setFailure({ kind: 'invalid' })
      announce(t('modelText.announceNoteFailed'))
    }
  }, [announce, applyState, input.attempt, input.profileId, input.topicKey, t, update])

  const cancel = useCallback(async (): Promise<void> => {
    const runId = runIdRef.current
    if (!runId) return
    try {
      const state = await window.sema.modelText.cancelAttemptNote({ runId })
      if (runIdRef.current !== runId) return
      if (state.status === 'noted' || state.status === 'failed') {
        applyState(state)
        return
      }
      runIdRef.current = null
      update({ noteRunId: null })
      setCancelled(true)
      announce(t('feedback.cancelled'))
    } catch {
      if (runIdRef.current !== runId) return
      runIdRef.current = null
      update({ noteRunId: null })
      setCancelled(true)
      announce(t('feedback.cancelled'))
    }
  }, [announce, applyState, t, update])

  const reset = useCallback((): void => {
    setFailure(null)
    setBlocked(false)
    setSlow(false)
    setCancelled(false)
  }, [])

  return {
    noting: input.session.noteRunId !== null,
    slow,
    cancelled,
    blocked,
    failure,
    start,
    cancel,
    reset
  }
}
