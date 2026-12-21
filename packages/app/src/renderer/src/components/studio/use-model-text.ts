import type { ModelText, ModelTextRunState, RunFailure, TopicDocumentBlock } from '@sema/shared'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

export interface ModelTextHandle {
  /** The durable stored model for the active topic, or null. */
  model: ModelText | null
  /** True while the first stored-model read for this topic is in flight. */
  loading: boolean
  running: boolean
  /** Provider done, durable write in flight: Cancel no longer applies. */
  settling: boolean
  /** The guidance the latest run started with, for a snapshot-faithful retry. */
  guidance: string | undefined
  slow: boolean
  /** A settled failure (or a start main rejected with a mapped kind). */
  failure: RunFailure | null
  /** Main refused the start because no connection exists: blocked, not failed. */
  blocked: boolean
  cancelled: boolean
  start: (guidance?: string) => Promise<void>
  cancel: () => Promise<void>
  reset: () => void
}

interface SnapshotState {
  /** The `(profileId, topicKey)` this snapshot belongs to; null until loaded. */
  key: string | null
  model: ModelText | null
  run: ModelTextRunState | null
  loading: boolean
  blocked: boolean
  cancelled: boolean
}

const EMPTY_SNAPSHOT: SnapshotState = {
  key: null,
  model: null,
  run: null,
  loading: false,
  blocked: false,
  cancelled: false
}

/**
 * Binds the Model text tab to main's per-topic run registry. The stored model
 * loads from `modelText:get` (opening a topic never calls a model); a run
 * rehydrates via `modelText:state` and follows `onChanged`, so navigation and
 * profile switches never cancel it — only the run-id Cancel does. The visible
 * snapshot is tagged with its owner key, so a topic switch derives the empty
 * loading view instead of flashing the previous topic's state.
 */
export function useModelText(input: {
  profileId: string
  topic: TopicDocumentBlock | null
  targetWords: number
  onAnnounce: (message: string) => void
}): ModelTextHandle {
  const { t } = useTranslation()
  const topic = input.topic
  const topicKey = topic?.key ?? null
  const ownerKey = topicKey ? `${input.profileId}\u0000${topicKey}` : null
  const [snapshot, setSnapshot] = useState<SnapshotState>(EMPTY_SNAPSHOT)
  const announce = input.onAnnounce

  const view: SnapshotState =
    snapshot.key === ownerKey
      ? snapshot
      : {
          key: ownerKey,
          model: null,
          run: null,
          loading: topicKey !== null,
          blocked: false,
          cancelled: false
        }

  const applyRun = useCallback(
    (state: ModelTextRunState): void => {
      if (state.profileId !== input.profileId || state.topicKey !== topicKey) return
      const key = `${state.profileId}\u0000${state.topicKey}`
      if (state.status === 'settled' && state.model) {
        announce(t('modelText.announceReady'))
      } else if (state.status === 'failed' && state.failure) {
        announce(t('modelText.announceFailed'))
      }
      setSnapshot((current) => {
        const base = current.key === key ? current : { ...EMPTY_SNAPSHOT, key, loading: false }
        return {
          ...base,
          run: state,
          model: state.model ?? base.model,
          loading: false,
          blocked: false,
          cancelled: state.status === 'cancelled' ? true : base.cancelled
        }
      })
    },
    [announce, input.profileId, t, topicKey]
  )

  useEffect(() => {
    return window.sema.modelText.onChanged(applyRun)
  }, [applyRun])

  // Load the stored model and any live run for this topic. A settled run read
  // here is a rehydration, not a fresh settle: it restores state silently.
  useEffect(() => {
    if (!topic || !topicKey || !ownerKey) return
    let active = true
    void Promise.all([
      window.sema.modelText.get({ profileId: input.profileId, topic }),
      window.sema.modelText.state({ profileId: input.profileId, topicKey })
    ])
      .then(([stored, live]) => {
        if (!active) return
        setSnapshot({
          key: ownerKey,
          model: live?.model ?? stored,
          run: live,
          loading: false,
          blocked: false,
          cancelled: live?.status === 'cancelled'
        })
      })
      .catch(() => {
        if (!active) return
        setSnapshot({
          key: ownerKey,
          model: null,
          run: null,
          loading: false,
          blocked: false,
          cancelled: false
        })
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input.profileId, ownerKey])

  const start = useCallback(
    async (guidance?: string): Promise<void> => {
      if (!topic || !topicKey || !ownerKey) return
      setSnapshot((current) =>
        current.key === ownerKey
          ? { ...current, blocked: false, cancelled: false }
          : { ...current, key: ownerKey, blocked: false, cancelled: false }
      )
      try {
        const state = await window.sema.modelText.start({
          profileId: input.profileId,
          topic,
          targetWords: input.targetWords,
          ...(guidance !== undefined ? { guidance } : {})
        })
        applyRun(state)
      } catch (error) {
        if ((error as Error).message.includes('connection-missing')) {
          setSnapshot((current) =>
            current.key === ownerKey
              ? { ...current, blocked: true }
              : { ...EMPTY_SNAPSHOT, key: ownerKey, blocked: true }
          )
          return
        }
        const failureState: ModelTextRunState = {
          runId: 'local-failure',
          profileId: input.profileId,
          topicKey,
          status: 'failed',
          elapsedMs: 0,
          slow: false,
          failure: { kind: 'invalid' },
          model: null
        }
        applyRun(failureState)
      }
    },
    [applyRun, input.profileId, input.targetWords, ownerKey, topic, topicKey]
  )

  const cancel = useCallback(async (): Promise<void> => {
    const run = view.run
    if (!run || run.status !== 'running' || !topicKey) return
    try {
      const state = await window.sema.modelText.cancel({
        profileId: input.profileId,
        topicKey,
        runId: run.runId
      })
      // A settle that beat the cancel stands; applyRun carries either outcome.
      applyRun(state)
    } catch {
      // The run is already gone from main; treat it as cancelled locally.
      setSnapshot((current) =>
        current.key === ownerKey && current.run
          ? { ...current, run: { ...current.run, status: 'cancelled' }, cancelled: true }
          : current
      )
    }
  }, [applyRun, input.profileId, ownerKey, topicKey, view.run])

  const reset = useCallback((): void => {
    setSnapshot((current) =>
      current.key === ownerKey ? { ...current, blocked: false, cancelled: false } : current
    )
  }, [ownerKey])

  return {
    model: view.model,
    loading: view.loading,
    running: view.run?.status === 'running',
    settling: view.run?.settling === true,
    guidance: view.run?.guidance,
    slow: view.run?.slow === true,
    failure: view.run?.status === 'failed' ? view.run.failure : null,
    blocked: view.blocked,
    cancelled: view.cancelled,
    start,
    cancel,
    reset
  }
}
