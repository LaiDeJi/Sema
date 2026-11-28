import {
  type DrillExercise,
  type DrillGenerationState,
  type DrillLength,
  type DrillMode,
  type DrillPreview,
  type DrillScope,
  type DrillSession,
  type DrillSessionSummary,
  type ProfileSettings,
  type RunFailureKind
} from '@sema/shared'
import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { drillResultFromAttempt, type DrillResultEntry } from '../../lib/drills'
import type { DrillIntent, SurfaceId } from '../../lib/shell'
import { DrillHistory, DrillHistoryDetail } from './drill-history'
import { DrillRange } from './drill-range'
import { DrillSessionView } from './drill-session'
import { DrillSummary } from './drill-summary'

export interface DrillsPageProps {
  profile: ProfileSettings
  intent: DrillIntent | null
  request: number
  onNavigate: (surface: SurfaceId) => void
  onCheckConnection: (kind?: RunFailureKind) => void
}

interface ActiveRound {
  sessionId: string
  scope: DrillScope
  chosenLength: DrillLength
  exercises: DrillExercise[]
}

function scopeFromIntent(intent: DrillIntent | null): DrillScope {
  if (intent?.mode === 'pick' && intent.category) {
    return { mode: 'pick', category: intent.category }
  }
  return { mode: 'weak-first' }
}

/**
 * 专项练习. The journal hands over one intent (`常错优先` from its header,
 * `自己挑` + category from a row); the page consumes it once per request and
 * never restarts a round on a re-render. All model calls and the session write
 * happen in main; this page only moves between range, round, and summary.
 */
export function DrillsPage({
  profile,
  intent,
  request,
  onNavigate,
  onCheckConnection
}: DrillsPageProps): JSX.Element {
  const [scope, setScope] = useState<DrillScope>(() => scopeFromIntent(intent))
  const [length, setLength] = useState<DrillLength>(6)
  const [preview, setPreview] = useState<DrillPreview | null>(null)
  const [previewError, setPreviewError] = useState(false)
  const [generation, setGeneration] = useState<DrillGenerationState | null>(null)
  const [startError, setStartError] = useState(false)
  const [screen, setScreen] = useState<
    'range' | 'session' | 'summary' | 'history' | 'history-detail'
  >('range')
  const [round, setRound] = useState<ActiveRound | null>(null)
  const [restoredJudgeRunId, setRestoredJudgeRunId] = useState<string | null>(null)
  const [results, setResults] = useState<Map<string, DrillResultEntry>>(new Map())
  const [summary, setSummary] = useState<DrillSession | null>(null)
  const [historyCount, setHistoryCount] = useState(0)
  const [history, setHistory] = useState<DrillSessionSummary[] | null>(null)
  const [historyError, setHistoryError] = useState(false)
  const [openSessionId, setOpenSessionId] = useState<string | null>(null)
  const [openSession, setOpenSession] = useState<DrillSession | null>(null)
  const [detailError, setDetailError] = useState(false)
  const [detailToken, setDetailToken] = useState(0)
  const [saveFailed, setSaveFailed] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)

  const consumedRequest = useRef(request)
  const startedRef = useRef<{ scope: DrillScope; length: DrillLength }>({ scope, length })
  const cancelledRuns = useRef(new Set<string>())
  const generationRef = useRef<DrillGenerationState | null>(null)
  const finishingRef = useRef(false)

  const adoptGeneration = useCallback(
    (state: DrillGenerationState): void => {
      if (state.profileId !== profile.id) return
      if (state.status !== 'cancelled' && cancelledRuns.current.has(state.runId)) return
      const current = generationRef.current
      if (state.status === 'cancelled' && current !== null && current.runId !== state.runId) {
        return
      }
      if (state.status === 'ready' && state.sessionId !== null && state.exercises.length > 0) {
        const started = startedRef.current
        setRound({
          sessionId: state.sessionId,
          scope: started.scope,
          chosenLength: started.length,
          exercises: state.exercises
        })
        setResults(new Map())
        setSaveFailed(false)
        setScreen('session')
        setGeneration(null)
        generationRef.current = null
        return
      }
      generationRef.current = state
      setGeneration(state)
    },
    [profile.id]
  )

  // One intent per handoff: a re-render never restarts a round or resets a
  // scope the user changed by hand.
  useEffect(() => {
    if (consumedRequest.current === request) return
    consumedRequest.current = request
    setScope(scopeFromIntent(intent))
    setRound(null)
    setSummary(null)
    setResults(new Map())
    setRestoredJudgeRunId(null)
    setScreen('range')
  }, [intent, request])

  useEffect(() => window.sema.drills.onGenerationChanged(adoptGeneration), [adoptGeneration])

  // Returning to 专项练习 restores the live round and a running generation.
  // Navigation never cancels: main owns both registries and settles them once.
  useEffect(() => {
    let active = true
    void Promise.all([
      window.sema.drills.generationState(profile.id).catch(() => null),
      window.sema.drills.roundState({ profileId: profile.id }).catch(() => null)
    ]).then(([liveGeneration, liveRound]) => {
      if (!active) return
      if (liveRound) {
        setRound({
          sessionId: liveRound.sessionId,
          scope: liveRound.scope,
          chosenLength: liveRound.chosenLength,
          exercises: liveRound.exercises
        })
        setResults(
          new Map(
            liveRound.attempts.map((attempt) => [
              attempt.sourceEventId,
              drillResultFromAttempt(attempt)
            ])
          )
        )
        setRestoredJudgeRunId(liveRound.judgeRunId)
        setScreen('session')
        return
      }
      if (liveGeneration) {
        generationRef.current = liveGeneration
        setGeneration(liveGeneration)
        setScreen('range')
      }
    })
    return () => {
      active = false
    }
  }, [profile.id])

  useEffect(() => {
    let active = true
    void window.sema.drills
      .preview({ profileId: profile.id, scope, length })
      .then((next) => {
        if (!active) return
        setPreview(next)
        setHistoryCount(next.practiceCount)
        setPreviewError(false)
      })
      .catch(() => {
        if (active) setPreviewError(true)
      })
    return () => {
      active = false
    }
  }, [profile.id, scope, length, reloadToken])

  const historyRequest = useRef(0)

  function openHistory(): void {
    const token = historyRequest.current + 1
    historyRequest.current = token
    setHistory(null)
    setHistoryError(false)
    setOpenSessionId(null)
    setOpenSession(null)
    setDetailError(false)
    setScreen('history')
    void window.sema.drills
      .history({ profileId: profile.id })
      .then((result) => {
        if (historyRequest.current !== token) return
        setHistory(result.sessions)
        setHistoryCount(result.total)
      })
      .catch(() => {
        if (historyRequest.current === token) setHistoryError(true)
      })
  }

  function openRound(sessionId: string): void {
    setOpenSessionId(sessionId)
    setOpenSession(null)
    setDetailError(false)
    setScreen('history-detail')
  }

  function retryDetail(): void {
    setOpenSession(null)
    setDetailError(false)
    setDetailToken((token) => token + 1)
  }

  // The detail is a read: `drills.get` only, never a re-judge or a write.
  useEffect(() => {
    if (screen !== 'history-detail' || openSessionId === null) return
    let active = true
    void window.sema.drills
      .get({ profileId: profile.id, sessionId: openSessionId })
      .then((session) => {
        if (active) setOpenSession(session)
      })
      .catch(() => {
        if (active) setDetailError(true)
      })
    return () => {
      active = false
    }
  }, [detailToken, openSessionId, profile.id, screen])

  function backToRange(): void {
    setScreen('range')
    setOpenSessionId(null)
    setOpenSession(null)
    setDetailError(false)
    setReloadToken((token) => token + 1)
  }

  function backToHistory(): void {
    setScreen('history')
    setOpenSessionId(null)
    setOpenSession(null)
    setDetailError(false)
  }

  function startRound(runScope: DrillScope = scope, runLength: DrillLength = length): void {
    startedRef.current = { scope: runScope, length: runLength }
    setScreen('range')
    setSummary(null)
    setRound(null)
    setResults(new Map())
    setStartError(false)
    setSaveFailed(false)
    setRestoredJudgeRunId(null)
    setGeneration(null)
    generationRef.current = null
    void window.sema.drills
      .start({ profileId: profile.id, scope: runScope, length: runLength })
      .then(adoptGeneration)
      .catch(() => setStartError(true))
  }

  function cancelGeneration(): void {
    if (generation === null) return
    cancelledRuns.current.add(generation.runId)
    setGeneration({ ...generation, status: 'cancelled' })
    generationRef.current = null
    void window.sema.drills
      .cancel({ profileId: profile.id, runId: generation.runId })
      .catch(() => {})
  }

  async function endRound(): Promise<void> {
    if (round === null || finishingRef.current) return
    finishingRef.current = true
    setSaveFailed(false)
    try {
      const finished = await window.sema.drills.finish({
        profileId: profile.id,
        sessionId: round.sessionId
      })
      setRound(null)
      setResults(new Map())
      setRestoredJudgeRunId(null)
      setGeneration(null)
      generationRef.current = null
      setReloadToken((token) => token + 1)
      if (finished.session) {
        setSummary(finished.session)
        setHistoryCount((count) => count + 1)
        setScreen('summary')
      } else {
        setScreen('range')
      }
    } catch {
      setSaveFailed(true)
    } finally {
      finishingRef.current = false
    }
  }

  function changeScope(mode: DrillMode): void {
    if (mode !== 'pick') {
      setScope({ mode })
      return
    }
    const category = scope.mode === 'pick' ? scope.category : preview?.categories[0]?.category
    if (category) setScope({ mode: 'pick', category })
  }

  function recordResult(sourceEventId: string, entry: DrillResultEntry): void {
    setResults((current) => new Map(current).set(sourceEventId, entry))
    setSaveFailed(false)
  }

  if (screen === 'session' && round !== null) {
    return (
      <DrillSessionView
        profile={profile}
        sessionId={round.sessionId}
        scope={round.scope}
        exercises={round.exercises}
        results={results}
        saveFailed={saveFailed}
        restoredJudgeRunId={restoredJudgeRunId}
        onResult={recordResult}
        onEnd={() => void endRound()}
        onCheckConnection={onCheckConnection}
      />
    )
  }

  if (screen === 'summary' && summary !== null) {
    return (
      <DrillSummary
        profile={profile}
        session={summary}
        onAgain={() => {
          setScope(summary.scope)
          setLength(summary.chosenLength)
          startRound(summary.scope, summary.chosenLength)
        }}
        onBack={() => onNavigate('journal')}
        onHistory={openHistory}
      />
    )
  }

  if (screen === 'history') {
    return (
      <DrillHistory
        sessions={history}
        error={historyError}
        onOpen={openRound}
        onBack={backToRange}
        onRetry={openHistory}
      />
    )
  }

  if (screen === 'history-detail') {
    return (
      <DrillHistoryDetail
        profile={profile}
        session={openSession}
        error={detailError}
        onBack={backToHistory}
        onRetry={retryDetail}
      />
    )
  }

  return (
    <DrillRange
      scope={scope}
      length={length}
      preview={preview}
      previewError={previewError}
      historyCount={historyCount}
      generation={generation}
      startError={startError}
      onScope={changeScope}
      onCategory={(category) => setScope({ mode: 'pick', category })}
      onLength={setLength}
      onStart={() => startRound()}
      onCancel={cancelGeneration}
      onRetryPreview={() => setReloadToken((token) => token + 1)}
      onRetryGeneration={() => startRound()}
      onHistory={openHistory}
      onNavigate={onNavigate}
      onCheckConnection={onCheckConnection}
    />
  )
}
