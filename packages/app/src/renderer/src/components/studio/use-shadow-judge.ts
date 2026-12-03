import type { RunFailure, ShadowJudgeState } from '@sema/shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ShadowSession } from '../../lib/shadow-session'
import { shadowVerdictKey } from '../../lib/shadow-verdicts'

export interface ShadowJudgeHandle {
  judging: boolean
  slow: boolean
  cancelled: boolean
  failure: RunFailure | null
  start: () => Promise<void>
  cancel: () => Promise<void>
  /** Clear a stale failure/slow/cancelled line when the attempt changes or the view exits. */
  reset: () => void
}

/**
 * Binds 自己写一遍's judgement to main's per-run state. The attempt never leaves
 * the renderer except in the one request; a remount reattaches by the run id
 * kept in the session, and a terminal judged result is written back to the
 * session. Nothing is stored on disk.
 */
export function useShadowJudge(input: {
  profileId: string
  documentId: string
  documentVersionId: string
  attempt: string
  session: ShadowSession
  update: (patch: Partial<ShadowSession>) => void
  onAnnounce: (message: string) => void
}): ShadowJudgeHandle {
  const { t } = useTranslation()
  const [slow, setSlow] = useState(false)
  const [cancelled, setCancelled] = useState(false)
  const [failure, setFailure] = useState<RunFailure | null>(null)
  const runIdRef = useRef<string | null>(input.session.judgeRunId)
  const update = input.update
  const announce = input.onAnnounce

  const applyState = useCallback(
    (state: ShadowJudgeState): void => {
      if (runIdRef.current !== state.runId) return
      if (state.status === 'running') {
        setSlow(state.slow)
        return
      }

      setSlow(false)
      if (state.status === 'judged' && state.judgement) {
        runIdRef.current = null
        setCancelled(false)
        update({ judgement: state.judgement, judgeRunId: null })
        announce(
          t('improvement.shadowAnnounceJudged', {
            verdict: t(shadowVerdictKey(state.judgement.verdict)),
            note: state.judgement.noteL1
          })
        )
        return
      }
      if (state.status === 'failed') {
        runIdRef.current = null
        setCancelled(false)
        update({ judgeRunId: null })
        setFailure(state.failure ?? { kind: 'invalid' })
        announce(t('improvement.shadowAnnounceFailed'))
        return
      }

      // Cancelled: the attempt stays with the learner and no card is added.
      runIdRef.current = null
      update({ judgeRunId: null })
      setCancelled(true)
      announce(t('feedback.cancelled'))
    },
    [announce, t, update]
  )

  useEffect(() => {
    return window.sema.improvement.onShadowJudgeChanged(applyState)
  }, [applyState])

  // A remount after navigation reattaches to the in-flight run; a terminal state
  // is applied once and then clears the run id from the session.
  useEffect(() => {
    const runId = input.session.judgeRunId
    runIdRef.current = runId
    if (!runId) return

    let active = true
    void window.sema.improvement
      .shadowJudgeState(runId)
      .then((state) => {
        if (!active) return
        if (state) {
          applyState(state)
          return
        }
        // A run main no longer knows about cannot be followed; clear the
        // session reference so the cancel control does not hang around.
        runIdRef.current = null
        update({ judgeRunId: null })
      })
      .catch(() => {
        if (!active) return
        runIdRef.current = null
        update({ judgeRunId: null })
      })
    return () => {
      active = false
    }
  }, [applyState, input.session.judgeRunId, update])

  const start = useCallback(async (): Promise<void> => {
    const attempt = input.attempt.trim()
    if (!attempt || runIdRef.current !== null) return

    const runId = crypto.randomUUID()
    runIdRef.current = runId
    setFailure(null)
    setSlow(false)
    setCancelled(false)
    update({ judgeRunId: runId, judgement: null })
    try {
      const state = await window.sema.improvement.shadowJudge({
        profileId: input.profileId,
        documentId: input.documentId,
        documentVersionId: input.documentVersionId,
        attempt,
        runId
      })
      applyState(state)
    } catch {
      if (runIdRef.current !== runId) return
      runIdRef.current = null
      update({ judgeRunId: null })
      setFailure({ kind: 'invalid' })
      announce(t('improvement.shadowAnnounceFailed'))
    }
  }, [
    announce,
    applyState,
    input.attempt,
    input.documentId,
    input.documentVersionId,
    input.profileId,
    t,
    update
  ])

  const cancel = useCallback(async (): Promise<void> => {
    const runId = runIdRef.current
    if (!runId) return
    try {
      const state = await window.sema.improvement.cancelShadowJudge({ runId })
      // An event may have already applied the terminal state; never overwrite it.
      if (runIdRef.current !== runId) return
      if (state.status === 'judged' || state.status === 'failed') {
        applyState(state)
        return
      }
      runIdRef.current = null
      update({ judgeRunId: null })
      setCancelled(true)
      announce(t('feedback.cancelled'))
    } catch {
      if (runIdRef.current !== runId) return
      runIdRef.current = null
      update({ judgeRunId: null })
      setCancelled(true)
      announce(t('feedback.cancelled'))
    }
  }, [announce, applyState, t, update])

  const reset = useCallback((): void => {
    setFailure(null)
    setSlow(false)
    setCancelled(false)
  }, [])

  return {
    judging: input.session.judgeRunId !== null,
    slow,
    cancelled,
    failure,
    start,
    cancel,
    reset
  }
}
