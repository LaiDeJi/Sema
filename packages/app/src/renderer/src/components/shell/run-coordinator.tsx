import type {
  DiscussionState,
  ModelTextRunState,
  DrillGenerationState,
  DrillJudgeState,
  ReviewMode,
  RunState,
  SecondOpinionState,
  TopicRunState
} from '@sema/shared'
import { useEffect, useRef } from 'react'
import { cleanCheckDue } from '../../lib/clean-check'
import {
  createRunNoticeTracker,
  type RunKind,
  type RunNotice,
  type RunObservation
} from '../../lib/run-notices'
import type { SurfaceId } from '../../lib/shell'

export interface RunCoordinatorProps {
  /** Null before the shell's profile has loaded; no notice is emitted then. */
  profileId: string | null
  surface: SurfaceId
  /** Replaces App's old duplicate feedback subscription. */
  onFeedbackSettled: () => void
  onNotice: (notice: RunNotice) => void
  /** A fresh, zero-issue correctness check settled in foreground Writing. */
  onCleanCheck: (profileId: string) => void
}

interface PublishedRun {
  runId: string
  profileId: string
  status: string
  failure?: { kind: string } | null
  /** Studio runs split completion copy between correctness and improvement. */
  mode?: ReviewMode
  /** Reused correctness reports are reads, never fresh checks. */
  reused?: boolean
  /** Zero is a real, successful correctness result. */
  issueCount?: number | null
  /** Topic runs report a failed cache write here. */
  cacheSaved?: boolean
}

/**
 * The one app-level subscriber to every model-run channel. It lives above the
 * surface tree, so navigating or switching profiles never unmounts a listener
 * and can never cancel a run. The pure tracker keys runs by profile + run id
 * and decides when a completion notice is due.
 */
export function RunCoordinator({
  profileId,
  surface,
  onFeedbackSettled,
  onNotice,
  onCleanCheck
}: RunCoordinatorProps): null {
  const foreground = useRef({ surface, profileId: profileId ?? '' })
  const callbacks = useRef({ onFeedbackSettled, onNotice, onCleanCheck })
  const trackerRef = useRef(createRunNoticeTracker())

  useEffect(() => {
    foreground.current = { surface, profileId: profileId ?? '' }
    callbacks.current = { onFeedbackSettled, onNotice, onCleanCheck }
  }, [surface, profileId, onFeedbackSettled, onNotice, onCleanCheck])

  useEffect(() => {
    const tracker = trackerRef.current

    function published<State extends PublishedRun>(kind: RunKind, state: State): void {
      const current = foreground.current
      if (!current.profileId) return
      // One feedback channel carries both studio modes; the notice follows the
      // mode the run started with, never the mode selected after a settle.
      const runKind: RunKind =
        kind === 'feedback' && state.mode === 'improvement' ? 'improvement' : kind
      const observation: RunObservation = {
        kind: runKind,
        runId: state.runId,
        profileId: state.profileId,
        status: state.status,
        failure: state.failure,
        ...(state.cacheSaved === false ? { sessionOnly: true } : {})
      }
      const outcome = tracker.observeOutcome(observation, current)
      if (outcome.notice) callbacks.current.onNotice(outcome.notice)
      if (kind === 'feedback' && (state.status === 'settled' || state.status === 'settled-empty')) {
        callbacks.current.onFeedbackSettled()
        if (
          cleanCheckDue({
            kind: runKind,
            status: state.status,
            issueCount: state.issueCount ?? null,
            reused: state.reused === true,
            freshSettle: outcome.freshSettle,
            runProfileId: state.profileId,
            foreground: current
          })
        ) {
          callbacks.current.onCleanCheck(state.profileId)
        }
      }
    }

    const observeFeedback = (state: RunState): void => published('feedback', state)
    const observeDiscussion = (state: DiscussionState): void => published('discussion', state)
    const observeSecondOpinion = (state: SecondOpinionState): void =>
      published('second-opinion', state)
    const observeTopics = (state: TopicRunState): void => published('topics', state)
    const observeGeneration = (state: DrillGenerationState): void =>
      published('drill-generation', state)
    const observeJudge = (state: DrillJudgeState): void => published('drill-judge', state)
    const observeModelText = (state: ModelTextRunState): void => published('model-text', state)

    const unsubscribers = [
      window.sema.feedback.onChanged(observeFeedback),
      window.sema.discussion.onChanged(observeDiscussion),
      window.sema.journal.secondOpinion.onChanged(observeSecondOpinion),
      window.sema.topics.onChanged(observeTopics),
      window.sema.drills.onGenerationChanged(observeGeneration),
      window.sema.drills.onJudgeChanged(observeJudge),
      window.sema.modelText.onChanged(observeModelText)
    ]
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe()
    }
  }, [])

  return null
}
