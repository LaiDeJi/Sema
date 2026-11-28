import {
  RUN_SLOW_MS,
  failureCopy,
  isUnchangedAnswer,
  proseAttributes,
  type DrillExercise,
  type DrillJudgeState,
  type DrillScope,
  type ProfileSettings,
  type RunFailure,
  type RunFailureKind
} from '@sema/shared'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { drillPipStatuses, verdictKey, type DrillResultEntry } from '../../lib/drills'
import { journalDate } from '../../lib/journal'
import { copyLanguageFor } from '../../lib/languages'
import { Button } from '../ui/button'
import { PageSurface } from '../shell/page-shell'
import { DrillPips } from './drill-pips'

export interface DrillSessionViewProps {
  profile: ProfileSettings
  sessionId: string
  scope: DrillScope
  exercises: DrillExercise[]
  results: ReadonlyMap<string, DrillResultEntry>
  /** True when the last finish attempt failed; the round is still in memory. */
  saveFailed: boolean
  /** An in-flight judge owned by main, restored after leaving and returning. */
  restoredJudgeRunId?: string | null
  onResult: (sourceEventId: string, entry: DrillResultEntry) => void
  onEnd: () => void
  /** A judging failure can hand off to Settings › connection with its kind. */
  onCheckConnection: (kind?: RunFailureKind) => void
}

/**
 * 专项练习's round: one sticky session bar with progress pips, then one
 * exercise at a time. The bar ends the round early without confirmation; the
 * judged and skipped exercises are saved by the page, and a navigation away
 * flushes the same way through the unmount hook.
 */
export function DrillSessionView({
  profile,
  sessionId,
  scope,
  exercises,
  results,
  saveFailed,
  restoredJudgeRunId = null,
  onResult,
  onEnd,
  onCheckConnection
}: DrillSessionViewProps): JSX.Element {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const resultsRef = useRef(results)

  useEffect(() => {
    resultsRef.current = results
  }, [results])

  // Leaving the round does not end or save it. Main keeps the exercises and
  // recorded attempts alive, including an in-flight judge, and the page
  // rehydrates them on return. Explicit `结束本轮` is the only finish action.

  const sourceEventIds = useMemo(
    () => exercises.map((exercise) => exercise.sourceEventId),
    [exercises]
  )
  const statuses = drillPipStatuses(sourceEventIds, results, index)
  const recorded = results.size
  const total = exercises.length
  const current = exercises[index]
  const scopeLabel =
    scope.mode === 'weak-first'
      ? t('drills.scopeWeak')
      : scope.mode === 'all'
        ? t('drills.scopeAll')
        : `${t('drills.scopePick')} · ${scope.category ?? ''}`

  return (
    <PageSurface>
      <div className="sticky top-0 z-20 -mx-9 mb-6 border-b border-line bg-desk/95 px-9 py-3 backdrop-blur max-[760px]:-mx-5 max-[760px]:px-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-label text-ink-2">{scopeLabel}</span>
          <span aria-hidden="true" className="text-ink-3">
            ·
          </span>
          <span className="text-label tabular-nums text-ink-2">
            {t('drills.position', { n: index + 1, total })}
          </span>
          <span aria-hidden="true" className="text-ink-3">
            ·
          </span>
          <button
            type="button"
            className="rounded px-1 py-0.5 text-label text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={onEnd}
          >
            {t('drills.endRound')}
          </button>
          <div className="ms-auto">
            <DrillPips
              statuses={statuses}
              recorded={recorded}
              label={t('drills.progressLabel')}
              valueText={t('drills.progressValue', { recorded, total })}
            />
          </div>
        </div>
        {saveFailed && (
          <p role="alert" className="mt-1.5 text-[11px] text-feedback">
            {t('drills.saveFailed')}
          </p>
        )}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        <span key={index}>{t('drills.announceNext', { n: index + 1, total })}</span>
      </p>

      {current && (
        <DrillQuestion
          key={current.sourceEventId}
          profile={profile}
          sessionId={sessionId}
          exercise={current}
          position={index + 1}
          total={total}
          initialResult={results.get(current.sourceEventId) ?? null}
          restoredJudgeRunId={restoredJudgeRunId}
          isLast={index === total - 1}
          onResult={onResult}
          onNext={() => setIndex((value) => Math.min(value + 1, total - 1))}
          onFinish={onEnd}
          onCheckConnection={onCheckConnection}
        />
      )}
    </PageSurface>
  )
}

export interface DrillJudgeFailureActionsProps {
  failure: RunFailure
  onRetry: () => void
  onSkip: () => void
  onCheckConnection: (kind?: RunFailureKind) => void
}

/**
 * The shared failure actions after a judging call, plus the drill's own skip.
 * `检查连接` carries the failure kind so Settings opens the key, model, or test
 * field that can repair it.
 */
export function DrillJudgeFailureActions({
  failure,
  onRetry,
  onSkip,
  onCheckConnection
}: DrillJudgeFailureActionsProps): JSX.Element {
  const { t } = useTranslation()
  return (
    <>
      <Button size="sm" onClick={onRetry}>
        {t('feedback.retry')}
      </Button>
      <Button variant="outline" size="sm" onClick={() => onCheckConnection(failure.kind)}>
        {t('feedback.checkConnection')}
      </Button>
      <Button variant="ghost" size="sm" onClick={onSkip}>
        {t('drills.skipAfterFailure')}
      </Button>
    </>
  )
}

interface DrillQuestionProps {
  profile: ProfileSettings
  sessionId: string
  exercise: DrillExercise
  position: number
  total: number
  /** Set when this exercise already has a result; a retry replaces it. */
  initialResult: DrillResultEntry | null
  /** Main-owned judge to reattach to after navigation, if one is live. */
  restoredJudgeRunId: string | null
  isLast: boolean
  onResult: (sourceEventId: string, entry: DrillResultEntry) => void
  onNext: () => void
  onFinish: () => void
  onCheckConnection: (kind?: RunFailureKind) => void
}

function DrillQuestion({
  profile,
  sessionId,
  exercise,
  position,
  total,
  initialResult,
  restoredJudgeRunId,
  isLast,
  onResult,
  onNext,
  onFinish,
  onCheckConnection
}: DrillQuestionProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const locale = copyLanguageFor(i18n.language)
  const answerId = useId()
  const explanationId = useId()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [answer, setAnswer] = useState(initialResult?.answer ?? exercise.sentence)
  const [entry, setEntry] = useState<DrillResultEntry | null>(initialResult)
  const [editing, setEditing] = useState(initialResult === null)
  const [hintOpen, setHintOpen] = useState(initialResult?.hintUsed ?? false)
  const [judging, setJudging] = useState<string | null>(null)
  const [judgingSlow, setJudgingSlow] = useState(false)
  const [failure, setFailure] = useState<RunFailure | null>(null)
  const [guard, setGuard] = useState(false)
  const [announcement, setAnnouncement] = useState<{ text: string; nonce: number } | null>(null)
  const announceNonce = useRef(0)

  const target = proseAttributes(profile.targetLanguage)
  const l1 = proseAttributes(profile.l1)
  const before = exercise.sentence.slice(0, exercise.targetStart)
  const marked = exercise.sentence.slice(exercise.targetStart, exercise.targetEnd)
  const after = exercise.sentence.slice(exercise.targetEnd)
  const resultLabel =
    entry?.status === 'skipped'
      ? t('drills.skippedLabel')
      : entry?.verdict
        ? t(verdictKey(entry.verdict))
        : ''
  const resultTone =
    entry?.status === 'skipped' || entry?.verdict === 'solved' ? 'text-ink' : 'text-feedback'

  useEffect(() => {
    if (editing) textareaRef.current?.focus()
  }, [editing])

  // The shared 20 s slow line: a quiet second line while judging keeps taking.
  useEffect(() => {
    if (judging === null) return
    const timer = window.setTimeout(() => setJudgingSlow(true), RUN_SLOW_MS)
    return () => window.clearTimeout(timer)
  }, [judging])

  const announce = useCallback((text: string): void => {
    announceNonce.current += 1
    setAnnouncement({ text, nonce: announceNonce.current })
  }, [])

  const applyJudgement = useCallback(
    (state: DrillJudgeState): void => {
      if (state.sourceEventId !== exercise.sourceEventId) return
      if (state.status === 'running') {
        setJudging(state.runId)
        setJudgingSlow(state.slow)
        return
      }
      setJudging(null)
      setJudgingSlow(false)
      if (state.status === 'judged' && state.judgement && !initialResult) {
        const next: DrillResultEntry = {
          status: 'judged',
          verdict: state.judgement.verdict,
          noteL1: state.judgement.noteL1,
          answer,
          hintUsed: hintOpen
        }
        setEntry(next)
        setEditing(false)
        onResult(exercise.sourceEventId, next)
        announce(
          t('drills.announceVerdict', {
            verdict: t(verdictKey(state.judgement.verdict)),
            note: state.judgement.noteL1
          })
        )
      } else if (state.status === 'failed') {
        setFailure(state.failure ?? { kind: 'invalid' })
        announce(t('drills.announceJudgeFailed'))
      } else if (state.status === 'cancelled') {
        announce(t('drills.announceCancelled'))
      }
    },
    [
      answer,
      announce,
      exercise.sourceEventId,
      hintOpen,
      initialResult,
      onResult,
      t,
      setEditing,
      setEntry,
      setFailure,
      setJudging,
      setJudgingSlow
    ]
  )

  // A judge live in main keeps its verdict and cancel action after navigation.
  useEffect(() => {
    if (!restoredJudgeRunId) return
    let active = true
    void window.sema.drills
      .judgeState(restoredJudgeRunId)
      .then((state) => {
        if (active && state) applyJudgement(state)
      })
      .catch(() => {})
    const unsubscribe = window.sema.drills.onJudgeChanged((state) => {
      if (state.runId === restoredJudgeRunId) applyJudgement(state)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [applyJudgement, restoredJudgeRunId])

  async function submit(): Promise<void> {
    if (judging !== null) return
    if (isUnchangedAnswer(exercise.sentence, answer)) {
      setGuard(true)
      announce(t('drills.unchanged'))
      return
    }
    setGuard(false)
    setFailure(null)
    setJudgingSlow(false)
    const runId = crypto.randomUUID()
    setJudging(runId)
    try {
      const state = await window.sema.drills.judge({
        profileId: profile.id,
        sessionId,
        sourceEventId: exercise.sourceEventId,
        answer,
        hintUsed: hintOpen,
        runId
      })
      if (state.status === 'judged' && state.judgement) {
        const next: DrillResultEntry = {
          status: 'judged',
          verdict: state.judgement.verdict,
          noteL1: state.judgement.noteL1,
          answer,
          hintUsed: hintOpen
        }
        setEntry(next)
        setEditing(false)
        onResult(exercise.sourceEventId, next)
        announce(
          t('drills.announceVerdict', {
            verdict: t(verdictKey(state.judgement.verdict)),
            note: state.judgement.noteL1
          })
        )
      } else if (state.status === 'unchanged') {
        setGuard(true)
        announce(t('drills.unchanged'))
      } else if (state.status === 'failed') {
        setFailure(state.failure ?? { kind: 'invalid' })
        announce(t('drills.announceJudgeFailed'))
      } else if (state.status === 'cancelled') {
        announce(t('drills.announceCancelled'))
      }
    } catch {
      setFailure({ kind: 'invalid' })
      announce(t('drills.announceJudgeFailed'))
    } finally {
      setJudging(null)
      setJudgingSlow(false)
    }
  }

  async function skip(): Promise<void> {
    if (judging !== null) return
    setFailure(null)
    setGuard(false)
    try {
      await window.sema.drills.skip({
        profileId: profile.id,
        sessionId,
        sourceEventId: exercise.sourceEventId,
        answer,
        hintUsed: true
      })
      const next: DrillResultEntry = {
        status: 'skipped',
        verdict: null,
        noteL1: null,
        answer,
        hintUsed: true
      }
      setEntry(next)
      setEditing(false)
      setHintOpen(true)
      onResult(exercise.sourceEventId, next)
      announce(t('drills.announceSkipped'))
    } catch {
      announce(t('drills.announceJudgeFailed'))
    }
  }

  function cancelJudge(): void {
    if (judging === null) return
    void window.sema.drills.cancelJudge({ profileId: profile.id, runId: judging })
  }

  return (
    <article aria-label={t('drills.position', { n: position, total })}>
      <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-micro text-ink-3">
        <span {...l1} className="prose-script">
          {exercise.category}
        </span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{journalDate(exercise.filedAt, locale)}</span>
        <span aria-hidden="true">·</span>
        <span className="max-w-[280px] truncate">{exercise.documentTitle}</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">
          {t('drills.sourceSeen', { count: exercise.seenCount })}
        </span>
      </p>

      <p {...target} className="prose-doc mt-3 text-ink" data-testid="drill-sentence">
        {before}
        <mark className="rounded-[2px] bg-feedback-soft text-ink underline decoration-feedback decoration-[1.5px] underline-offset-2">
          {marked}
        </mark>
        {after}
      </p>

      <div className="mt-4 border-t border-line pt-3">
        <p className="text-[12.5px] leading-[1.8] text-ink-2">{t('drills.instruction')}</p>
        <p {...l1} className="prose-script mt-1 text-[12.5px] leading-[1.8] text-ink-2">
          {exercise.instructionL1}
        </p>
      </div>

      <div className="mt-3">
        {hintOpen ? (
          <>
            <p className="text-micro tracking-[0.02em] text-ink-3">{t('drills.explanation')}</p>
            <p
              id={explanationId}
              {...l1}
              className="prose-script mt-1 border-s-2 border-line ps-2.5 text-caption leading-[1.8] text-ink-2"
            >
              {exercise.explanationL1}
            </p>
          </>
        ) : (
          <button
            type="button"
            aria-expanded={false}
            aria-controls={explanationId}
            className="rounded px-1 py-0.5 text-label text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={() => setHintOpen(true)}
          >
            {t('drills.explanation')}
          </button>
        )}
      </div>

      {entry && (
        <div className="mt-4 rounded-token border border-line bg-card px-4 py-3">
          <p className={`text-control font-medium ${resultTone}`}>{resultLabel}</p>
          {entry.noteL1 && (
            <p {...l1} className="prose-script mt-1 text-caption leading-[1.8] text-ink-2">
              {entry.noteL1}
            </p>
          )}
          <div className="mt-2.5 border-t border-dashed border-line-strong pt-2.5">
            <p className="flex flex-wrap items-baseline gap-x-2 text-micro text-ink-3">
              <span>{t('drills.suggestion')}</span>
              <span>{t('drills.suggestionNote')}</span>
            </p>
            <p {...target} className="prose-script prose-fix mt-1 text-body leading-[1.7] text-ink">
              {exercise.suggestedFix}
            </p>
          </div>
        </div>
      )}

      {editing && (
        <div className="mt-4">
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <label htmlFor={answerId} className="text-micro tracking-[0.02em] text-ink-3">
              {t('drills.answerLabel')}
            </label>
            <span className="text-micro text-ink-3">{t('drills.judgingNotice')}</span>
          </div>
          <textarea
            id={answerId}
            ref={textareaRef}
            name="drill-answer"
            {...target}
            rows={3}
            spellCheck={false}
            autoComplete="off"
            disabled={judging !== null}
            aria-busy={judging !== null}
            aria-describedby={guard ? `${answerId}-guard` : undefined}
            className="prose-script w-full resize-y rounded-token border border-line-strong bg-card px-3 py-2.5 text-body leading-[1.8] text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-70"
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                void submit()
              }
            }}
          />
          {guard && (
            <p id={`${answerId}-guard`} role="alert" className="mt-1.5 text-[11px] text-feedback">
              {t('drills.unchanged')}
            </p>
          )}

          {failure && (
            <div className="mt-3 border-s-2 border-feedback py-0.5 ps-3">
              <h3 className="text-control font-medium text-feedback">
                {failureCopy(failure, i18n.language).headline}
              </h3>
              <p className="mt-1 text-caption leading-[1.8] text-ink-2">
                {failureCopy(failure, i18n.language).sentence}
              </p>
            </div>
          )}

          {judging !== null ? (
            <div className="mt-3">
              <div className="run-hairline" aria-hidden="true" />
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="text-label text-ink-2">{t('drills.judging')}</span>
                <Button variant="outline" size="sm" onClick={cancelJudge}>
                  {t('drills.cancel')}
                </Button>
              </div>
              {judgingSlow && (
                <p className="mt-1.5 text-label leading-[1.8] text-ink-3">{t('drills.slow')}</p>
              )}
            </div>
          ) : (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {failure ? (
                <DrillJudgeFailureActions
                  failure={failure}
                  onRetry={() => void submit()}
                  onSkip={() => void skip()}
                  onCheckConnection={onCheckConnection}
                />
              ) : (
                <>
                  <Button size="sm" onClick={() => void submit()}>
                    {t('drills.submit')}
                  </Button>
                  {entry && (
                    <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                      {t('drills.cancel')}
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {!editing && entry && (
        <div className="mt-3 flex flex-wrap gap-2">
          {entry.status === 'judged' && entry.verdict !== 'solved' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFailure(null)
                setEditing(true)
              }}
            >
              {t('drills.retryAnswer')}
            </Button>
          )}
          <Button size="sm" onClick={isLast ? onFinish : onNext}>
            {isLast ? t('drills.seeSummary') : t('drills.next')}
          </Button>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        <span key={announcement?.nonce ?? 'idle'}>{announcement?.text ?? ''}</span>
      </p>
    </article>
  )
}
