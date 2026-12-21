import {
  SCENARIOS,
  failureCopy,
  languageById,
  levelFor,
  proseAttributes,
  resolveTargetVariety,
  suggestedPracticeMinimum,
  targetUnit,
  varietyById,
  type DocumentSummary,
  type ProfileSettings,
  type RunFailureKind,
  type ScenarioId,
  type TopicRefinement
} from '@sema/shared'
import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { unitLabel as writingUnitLabel } from '../../lib/documents'
import { copyLanguageFor } from '../../lib/languages'
import {
  candidateScenarioLabel,
  initialTopicRequest,
  modelTextHandoff,
  rerollOneRequest,
  startedTopicDocuments,
  topicHandoff,
  type ModelTextHandoff,
  type TopicHandoff
} from '../../lib/topics'
import { Button } from '../ui/button'
import { PageHeader, PageSurface } from '../shell/page-shell'
import { cn } from '../../lib/utils'
import { useTopicRun } from './use-topic-run'

export interface TopicsPageProps {
  profile: ProfileSettings
  /** `用这篇` hands the candidate to #26's prefilled new-document panel. */
  onUseTopic: (handoff: TopicHandoff) => void
  /** `范文`: the studio's Model text tab for this candidate (ADR-0011). */
  onOpenModelText?: (handoff: ModelTextHandoff) => void
  /** `自拟题目`: the new-document panel in own-topic mode (ADR-0011). */
  onOwnTopic?: () => void
  onCheckConnection: (kind?: RunFailureKind) => void
}

const CHIP_CLASS =
  'inline-flex items-center justify-center gap-1 rounded-full border px-3 py-1 text-caption transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

const LINK_CLASS =
  'px-1 text-caption text-ink-3 underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45'

function scenarioLabel(
  scenario: { kind: 'preset'; id: ScenarioId } | { kind: 'custom'; text: string },
  language: 'zh' | 'en'
): string {
  return scenario.kind === 'preset'
    ? (SCENARIOS.find((entry) => entry.id === scenario.id)?.label[language] ?? scenario.id)
    : scenario.text
}

function refinementLabel(refinement: TopicRefinement, language: 'zh' | 'en'): string {
  if (refinement.kind === 'scenario') {
    return scenarioLabel({ kind: 'preset', id: refinement.scenarioId }, language)
  }
  return refinement.text
}

/**
 * 选题 (docs/design/topics.md). Entering never calls the model: a saved batch
 * is shown first, and an empty profile gets an explicit Generate action. The
 * status line is the only thing that changes while a run is live — candidates
 * appear together at the one settle, always in returned order. A full reroll
 * keeps the old batch visible and dimmed while the run is live; once it
 * settles, the new batch replaces it one-way.
 */
export function TopicsPage({
  profile,
  onUseTopic,
  onOpenModelText,
  onOwnTopic,
  onCheckConnection
}: TopicsPageProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const { state, start, cancel, setRefinement } = useTopicRun(profile.id)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [showBasis, setShowBasis] = useState(false)
  const [openStarters, setOpenStarters] = useState<ReadonlySet<string>>(new Set())
  const [draftScenario, setDraftScenario] = useState<ScenarioId | null>(null)
  const [draftRequest, setDraftRequest] = useState('')
  const [started, setStarted] = useState<ReadonlyMap<string, DocumentSummary>>(new Map())
  const lastAttempt = useRef<{
    request: ReturnType<typeof initialTopicRequest>
    mode: 'initial' | 'reroll-one' | 'reroll-all'
  } | null>(null)

  const labelLanguage = copyLanguageFor(i18n.language) === 'zh-CN' ? 'zh' : 'en'
  const run = state.run
  const loading = state.loading
  const running = run?.status === 'running'
  const settling = running && run?.settling === true
  const cacheWarning = !state.cacheSaved
  const failure = run?.status === 'failed' ? run.failure : null
  const settledEmpty = run?.status === 'settled-empty'
  const cancelled = run?.status === 'cancelled'
  const batch = state.batch
  const basis = batch?.basis ?? null
  const dimBatch = running && state.mode === 'reroll-all' && batch !== null
  const varietyId =
    basis?.targetVariety ?? resolveTargetVariety(profile.targetLanguage, profile.targetVariety)
  const resolvedVariety = varietyId ? varietyById(varietyId) : null

  const level = levelFor(profile.level.framework, profile.level.level)
  const levelText = level.label[labelLanguage]
  const targetLanguage = languageById(profile.targetLanguage)
  const l1Language = languageById(profile.l1)
  const target = proseAttributes(profile.targetLanguage)
  const l1Attrs = proseAttributes(profile.l1)
  const pendingTarget = suggestedPracticeMinimum(profile.level.framework, profile.level.level)
  const pendingUnit = targetUnit(profile.targetLanguage)
  const basisTarget = basis?.targetWords ?? pendingTarget
  const basisUnit = basis?.unit ?? pendingUnit
  const unitLabel = (target: number, unit: typeof pendingUnit): string =>
    writingUnitLabel(t, profile.targetLanguage, unit, target)

  const categoriesText = basis?.topCategories
    .map((entry) => `${entry.category} ${entry.count}`)
    .join(' / ')
  const summary = [
    levelText,
    targetLanguage.endonym,
    basis
      ? basis.topCategories.length > 0
        ? categoriesText
        : t('topics.basisEmptyJournal')
      : loading || running
        ? t('topics.basisPending')
        : t('topics.basisIdle')
  ].join(' · ')

  function launch(
    request: ReturnType<typeof initialTopicRequest>,
    mode: 'initial' | 'reroll-one' | 'reroll-all'
  ): void {
    lastAttempt.current = { request, mode }
    void start(request, mode)
  }

  // `已开始 · N 词` / `继续写` read the same document summaries the studio
  // uses. A creation navigates away and remounts this page; a focus refresh
  // also covers a document that appeared while the batch stayed on screen.
  useEffect(() => {
    let active = true
    const refresh = (): void => {
      void window.sema.documents
        .list(profile.id)
        .then((documents) => {
          if (active) setStarted(startedTopicDocuments(documents))
        })
        .catch(() => {
          if (active) setStarted(new Map())
        })
    }

    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [profile.id])

  function retry(): void {
    const attempt = lastAttempt.current
    if (!attempt) return
    void start(attempt.request, attempt.mode)
  }

  function generate(): void {
    launch(initialTopicRequest(profile.id, state.refinement, null), 'initial')
  }

  function rerollAll(refinement: TopicRefinement | null = state.refinement): void {
    launch(initialTopicRequest(profile.id, refinement, batch), 'reroll-all')
  }

  function rerollOne(index: number): void {
    launch(rerollOneRequest(profile.id, state.refinement, batch, index), 'reroll-one')
  }

  function another(): void {
    launch(initialTopicRequest(profile.id, state.refinement, batch), 'reroll-all')
  }

  function openAdjust(): void {
    setDraftScenario(state.refinement?.kind === 'scenario' ? state.refinement.scenarioId : null)
    setDraftRequest(state.refinement?.kind === 'request' ? state.refinement.text : '')
    setAdjustOpen(true)
  }

  function applyAdjust(): void {
    const next: TopicRefinement | null = draftScenario
      ? { kind: 'scenario', scenarioId: draftScenario }
      : draftRequest.trim()
        ? { kind: 'request', text: draftRequest.trim() }
        : null
    setAdjustOpen(false)
    setRefinement(next)
    // With a visible batch, applying the brief regenerates immediately. On an
    // empty surface it only arms the explicit Generate action.
    if (batch) rerollAll(next)
  }

  function toggleStarter(key: string): void {
    setOpenStarters((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const derivedAnnouncement =
    run?.status === 'settled'
      ? t('topics.announceSettled', { count: run.batch?.candidates.length ?? 0 })
      : settledEmpty
        ? t('topics.announceEmpty')
        : failure
          ? t('topics.announceFailed', {
              headline: failureCopy(failure, i18n.language).headline
            })
          : cancelled
            ? t('topics.announceCancelled')
            : ''

  const runOverlay = running ? (
    <div
      className="surface-overlay absolute inset-0 z-50 flex flex-col items-center justify-center px-8 py-10 text-center"
      aria-busy="true"
    >
      <div className="relative z-50 w-full max-w-[320px] rounded-token border border-line-strong bg-card px-5 py-4 shadow-[var(--shadow-panel)]">
        <div className="run-hairline" aria-hidden="true" />
        <p className="mt-3 text-control font-medium text-ink">
          {settling
            ? t('topics.saving')
            : state.mode === 'reroll-one'
              ? t('topics.generatingOne')
              : t('topics.generating')}
        </p>
        {run?.slow && !settling && (
          <p className="mt-1 text-label leading-[1.8] text-ink-3">{t('feedback.slow')}</p>
        )}
        {!settling && (
          <Button size="sm" className="mt-3" onClick={() => void cancel()}>
            {t('topics.cancel')}
          </Button>
        )}
      </div>
    </div>
  ) : undefined

  return (
    <PageSurface overlay={runOverlay}>
      <div className="relative">
        <div
          className={cn('relative', running && 'pointer-events-none select-none opacity-45')}
          aria-hidden={running || undefined}
          inert={running || undefined}
        >
          <PageHeader
            title={t('shell.navTopics')}
            sub={t('topics.sub')}
            action={
              <span className="flex items-center gap-2">
                {onOwnTopic && (
                  <Button variant="outline" size="sm" disabled={running} onClick={onOwnTopic}>
                    {t('topics.ownTopic')}
                  </Button>
                )}
                {batch && !running && (
                  <Button size="sm" onClick={() => rerollAll()}>
                    {t('topics.rerollAll')}
                  </Button>
                )}
              </span>
            }
          />

          <p className="sr-only" role="status" aria-live="polite">
            <span key={`${run?.runId ?? 'idle'}:${run?.status ?? 'idle'}`}>
              {derivedAnnouncement}
            </span>
          </p>

          <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-micro tracking-[0.02em] text-ink-3">{t('topics.basis')}</span>
            <span className="min-w-0 flex-1 text-caption leading-[1.7] text-ink-2">{summary}</span>
            <span className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                className={LINK_CLASS}
                aria-expanded={showBasis}
                onClick={() => setShowBasis((value) => !value)}
              >
                {showBasis ? t('topics.basisHide') : t('topics.basisShow')}
              </button>
              <button
                type="button"
                className={LINK_CLASS}
                aria-expanded={adjustOpen}
                disabled={running}
                onClick={() => (adjustOpen ? setAdjustOpen(false) : openAdjust())}
              >
                {t('topics.adjust')}
              </button>
            </span>
          </div>

          {state.refinement && (
            <p className="mb-3 text-[11px] leading-[1.7] text-ink-3">
              {t('topics.basisRefinement')} · {refinementLabel(state.refinement, labelLanguage)}
            </p>
          )}

          {showBasis && (
            <dl className="mb-4 grid grid-cols-[92px_1fr] gap-x-4 gap-y-2 rounded-token border border-line bg-panel px-4 py-3 text-caption leading-[1.7] max-[560px]:grid-cols-1">
              <dt className="text-ink-3">{t('topics.basisTargetLanguage')}</dt>
              <dd className="text-ink-2">
                {t('topics.basisTargetLanguageValue', { language: targetLanguage.endonym })}
              </dd>
              {resolvedVariety && (
                <>
                  <dt className="text-ink-3">{t('topics.basisVariety')}</dt>
                  <dd className="text-ink-2">
                    {t('topics.basisVarietyValue', { variety: resolvedVariety.endonym })}
                  </dd>
                </>
              )}
              <dt className="text-ink-3">{t('topics.basisL1')}</dt>
              <dd className="text-ink-2">
                {t('topics.basisL1Value', { language: l1Language.endonym })}
              </dd>
              <dt className="text-ink-3">{t('topics.basisLevel')}</dt>
              <dd className="text-ink-2">
                {t('topics.basisLevelValue', {
                  level: levelText,
                  target: basisTarget,
                  unit: unitLabel(basisTarget, basisUnit)
                })}
              </dd>
              <dt className="text-ink-3">{t('topics.basisScenarios')}</dt>
              <dd className="text-ink-2">
                {basis
                  ? basis.scenarios.length > 0
                    ? basis.scenarios
                        .map((scenario) => scenarioLabel(scenario, labelLanguage))
                        .join(' / ')
                    : t('topics.basisScenariosNone')
                  : profile.scenarios.length > 0
                    ? profile.scenarios
                        .map((scenario) => scenarioLabel(scenario, labelLanguage))
                        .join(' / ')
                    : t('topics.basisScenariosNone')}
              </dd>
              <dt className="text-ink-3">{t('topics.basisTop')}</dt>
              <dd className="text-ink-2">
                {basis
                  ? basis.topCategories.length > 0
                    ? t('topics.basisTopValue', { categories: categoriesText })
                    : t('topics.basisEmptyJournal')
                  : loading || running
                    ? t('topics.basisPending')
                    : t('topics.basisIdle')}
              </dd>
              <dt className="text-ink-3">{t('topics.basisUsed')}</dt>
              <dd className="text-ink-2">
                {basis
                  ? t('topics.basisUsedValue', { count: basis.usedTopicCount })
                  : loading || running
                    ? t('topics.basisPending')
                    : t('topics.basisIdle')}
              </dd>
              {basis?.refinement && (
                <>
                  <dt className="text-ink-3">{t('topics.basisRefinement')}</dt>
                  <dd className="text-ink-2">{refinementLabel(basis.refinement, labelLanguage)}</dd>
                </>
              )}
              <dt className="text-ink-3">{t('topics.basisNotRead')}</dt>
              <dd className="text-ink-2">{t('topics.basisNotReadValue')}</dd>
            </dl>
          )}

          {adjustOpen && (
            <section
              aria-label={t('topics.adjustLabel')}
              className="mb-4 rounded-token border border-line bg-panel px-4 py-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-micro tracking-[0.02em] text-ink-3">
                  {t('topics.adjustScenario')}
                </span>
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label={t('topics.adjustScenario')}
                >
                  <button
                    type="button"
                    aria-pressed={draftScenario === null}
                    className={cn(
                      CHIP_CLASS,
                      draftScenario === null
                        ? 'border-accent bg-accent text-accent-ink hover:bg-accent-hover'
                        : 'border-line-strong bg-card text-ink-2 hover:bg-hover'
                    )}
                    onClick={() => setDraftScenario(null)}
                  >
                    {t('topics.adjustMixed')}
                  </button>
                  {SCENARIOS.filter((scenario) =>
                    profile.scenarios.some(
                      (entry) => entry.kind === 'preset' && entry.id === scenario.id
                    )
                  ).map((scenario) => (
                    <button
                      key={scenario.id}
                      type="button"
                      aria-pressed={draftScenario === scenario.id}
                      className={cn(
                        CHIP_CLASS,
                        draftScenario === scenario.id
                          ? 'border-accent bg-accent text-accent-ink hover:bg-accent-hover'
                          : 'border-line-strong bg-card text-ink-2 hover:bg-hover'
                      )}
                      onClick={() => {
                        setDraftScenario(scenario.id)
                        setDraftRequest('')
                      }}
                    >
                      {scenario.label[labelLanguage]}
                    </button>
                  ))}
                </div>
              </div>

              <label className="mt-3 block">
                <span className="mb-[5px] block text-micro tracking-[0.02em] text-ink-3">
                  {t('topics.adjustRequest')}
                </span>
                <input
                  name="topic-adjust-request"
                  className="w-full rounded-token border border-line-strong bg-card px-[11px] py-[9px] text-control text-ink placeholder:text-ink-3/75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                  value={draftRequest}
                  maxLength={400}
                  autoComplete="off"
                  placeholder={t('topics.adjustPlaceholder')}
                  onChange={(event) => {
                    setDraftRequest(event.target.value)
                    if (event.target.value.trim().length > 0) setDraftScenario(null)
                  }}
                />
              </label>

              <p className="mt-2 text-[11px] leading-[1.7] text-ink-3">{t('topics.adjustHint')}</p>
              <div className="mt-3 flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setAdjustOpen(false)}>
                  {t('topics.adjustCancel')}
                </Button>
                <Button size="sm" onClick={applyAdjust} disabled={running}>
                  {batch ? t('topics.adjustApply') : t('topics.adjustUse')}
                </Button>
              </div>
            </section>
          )}

          {cacheWarning && !running && (
            <p className="mb-4 text-caption leading-[1.8] text-ink-3" role="status">
              {t('topics.cacheWarning')}
            </p>
          )}

          {failure && (
            <div className="mb-4 border-s-2 border-feedback py-0.5 ps-3">
              <h2 className="text-control font-medium text-feedback">
                {failureCopy(failure, i18n.language).headline}
              </h2>
              <p className="mt-1 text-caption leading-[1.8] text-ink-2">
                {failureCopy(failure, i18n.language).sentence}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-3">
                <Button variant="outline" size="sm" onClick={retry}>
                  {t('topics.retry')}
                </Button>
                <button
                  type="button"
                  className={LINK_CLASS}
                  onClick={() => onCheckConnection(failure.kind)}
                >
                  {t('topics.checkConnection')}
                </button>
              </div>
            </div>
          )}

          {cancelled && !running && batch === null && (
            <div className="mb-4" role="status">
              <p className="text-caption leading-[1.8] text-ink-3">{t('topics.cancelled')}</p>
              <Button variant="outline" size="sm" className="mt-2" onClick={retry}>
                {t('topics.retry')}
              </Button>
            </div>
          )}

          {cancelled && !running && batch !== null && (
            <p className="mb-4 text-caption text-ink-3" role="status">
              {t('topics.cancelled')}
            </p>
          )}

          {settledEmpty && (
            <div className="mb-4 rounded-token border border-dashed border-line-strong px-5 py-6 text-center">
              <h2 className="text-[15px] font-medium">{t('topics.emptyTitle')}</h2>
              <p className="mt-1 text-caption leading-[1.8] text-ink-3">{t('topics.emptyBody')}</p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
                <Button variant="outline" size="sm" onClick={retry}>
                  {t('topics.emptyRetry')}
                </Button>
                <button type="button" className={LINK_CLASS} onClick={another}>
                  {t('topics.emptyAnother')}
                </button>
              </div>
            </div>
          )}

          {state.blocked && !running && (
            <div className="mb-4" role="status">
              <p className="text-control text-ink-2">{t('topics.blocked')}</p>
              <button
                type="button"
                className={cn(LINK_CLASS, 'mt-2')}
                onClick={() => onCheckConnection()}
              >
                {t('topics.checkConnection')}
              </button>
            </div>
          )}

          {!loading &&
            !batch &&
            !running &&
            !failure &&
            !cancelled &&
            !settledEmpty &&
            !state.blocked && (
              <div className="mb-4 rounded-token border border-dashed border-line-strong px-5 py-6 text-center">
                <h2 className="text-[15px] font-medium">{t('topics.idleTitle')}</h2>
                <p className="mt-1 text-caption leading-[1.8] text-ink-3">{t('topics.idleBody')}</p>
                <Button size="sm" className="mt-3" onClick={generate}>
                  {t('topics.generate')}
                </Button>
              </div>
            )}

          {batch && (
            <section
              aria-label={t('topics.batchLabel')}
              aria-busy={running || undefined}
              className={cn('transition-opacity', dimBatch && 'opacity-45')}
            >
              <ol className="space-y-3">
                {batch.candidates.map((candidate, index) => {
                  const scenario = candidateScenarioLabel(candidate, labelLanguage)
                  const focusCount = candidate.focusCategory
                    ? (basis?.topCategories.find(
                        (entry) => entry.category === candidate.focusCategory
                      )?.count ?? null)
                    : null
                  const starterOpen = openStarters.has(candidate.key)
                  const starterId = `topic-starter-${candidate.key}`
                  const startedDocument = started.get(candidate.key)
                  return (
                    <li key={candidate.key}>
                      <article className="rounded-token border border-line bg-card px-5 py-4 max-[560px]:px-4">
                        <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-ink-3">
                          <span className="rounded-full border border-line px-2 py-0.5">
                            {scenario ?? t('topics.scenarioNone')}
                          </span>
                          {candidate.focusCategory && (
                            <span
                              {...l1Attrs}
                              className="prose-script rounded-full border border-line px-2 py-0.5"
                            >
                              {focusCount !== null
                                ? t('topics.focusChip', {
                                    category: candidate.focusCategory,
                                    count: focusCount
                                  })
                                : candidate.focusCategory}
                            </span>
                          )}
                          <span className="ms-auto tabular-nums">
                            {t('topics.targetHint', {
                              band: levelText,
                              target: candidate.targetWords,
                              unit: unitLabel(candidate.targetWords, candidate.unit)
                            })}
                          </span>
                        </div>

                        <h2
                          {...target}
                          className="prose-script text-[17px] font-medium leading-[1.45] tracking-[-0.005em]"
                        >
                          {candidate.title}
                        </h2>
                        <p
                          {...target}
                          className="prose-script mt-1.5 text-[13.5px] leading-[1.8] text-ink-2"
                        >
                          {candidate.prompt}
                        </p>
                        <p
                          {...l1Attrs}
                          className="prose-script mt-2.5 border-s-2 border-line-strong ps-2.5 text-caption leading-[1.8] text-ink-3"
                        >
                          {candidate.whyL1}
                        </p>

                        {starterOpen && candidate.starter && (
                          <div id={starterId} className="mt-3 rounded-token bg-panel px-3.5 py-2.5">
                            <p
                              {...target}
                              className="prose-script text-[13.5px] leading-[1.8] text-ink"
                            >
                              “{candidate.starter.text}”
                            </p>
                            <p
                              {...l1Attrs}
                              className="prose-script mt-1 text-label leading-[1.7] text-ink-3"
                            >
                              {candidate.starter.glossL1}
                            </p>
                          </div>
                        )}

                        <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                          {startedDocument ? (
                            <>
                              <Button
                                size="sm"
                                disabled={running}
                                onClick={() =>
                                  onUseTopic(
                                    topicHandoff(candidate, batch.createdAt, startedDocument.id)
                                  )
                                }
                              >
                                {t('topics.continueWriting')}
                              </Button>
                              <span className="text-[11px] text-ink-3 tabular-nums">
                                {t('topics.started', {
                                  count: startedDocument.wordCount,
                                  unit: writingUnitLabel(
                                    t,
                                    profile.targetLanguage,
                                    startedDocument.meta.unit,
                                    startedDocument.wordCount
                                  )
                                })}
                              </span>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              disabled={running}
                              onClick={() => onUseTopic(topicHandoff(candidate, batch.createdAt))}
                            >
                              {t('topics.useThis')}
                            </Button>
                          )}
                          {onOpenModelText && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={running}
                              onClick={() =>
                                onOpenModelText(
                                  modelTextHandoff(candidate, batch.createdAt, startedDocument?.id)
                                )
                              }
                            >
                              {t('topics.modelText')}
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={running}
                            onClick={() => rerollOne(index)}
                          >
                            {t('topics.rerollOne')}
                          </Button>
                          {candidate.starter && (
                            <button
                              type="button"
                              className={cn(LINK_CLASS, 'ms-auto')}
                              aria-expanded={starterOpen}
                              aria-controls={starterId}
                              onClick={() => toggleStarter(candidate.key)}
                            >
                              {starterOpen ? t('topics.starterHide') : t('topics.starterShow')}
                            </button>
                          )}
                        </div>
                      </article>
                    </li>
                  )
                })}
              </ol>

              <p className="mt-4 text-[11px] text-ink-3">{t('topics.batchNote')}</p>
            </section>
          )}
        </div>
      </div>
    </PageSurface>
  )
}
