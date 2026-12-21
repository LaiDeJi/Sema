import {
  failureActions,
  failureCopy,
  reviewModeOf,
  targetUnit,
  type ProfileSettings,
  type ReviewMode,
  type RunFailureKind,
  type TopicDocumentBlock
} from '@sema/shared'
import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SurfaceId } from '../../lib/shell'
import { topicBlockToCandidate, type ModelTextHandoff, type TopicHandoff } from '../../lib/topics'
import { documentGate } from '../../lib/documents'
import {
  categoryFilterAfterSelection,
  orderIssues,
  reviewKeyAction,
  versionLabel
} from '../../lib/review'
import {
  initialReviewSession,
  resolveReportVersionId,
  reviewSessionReducer,
  shouldAutoOpenSettledRun,
  type ReviewSessionAction
} from '../../lib/review-session'
import { reviewPresentation } from '../../lib/review-availability'
import { editorFocusAction } from '../../lib/studio-focus'
import { cn } from '../../lib/utils'
import { CongratsView } from '../shell/congrats-view'
import { Button } from '../ui/button'
import { EditorPane } from './editor-pane'
import { InspectorPane } from './inspector-pane'
import {
  NewDocumentPanel,
  type NewDocumentPrefill,
  type NewDocumentSubmission
} from './new-document-panel'
import { ImprovementPane } from './improvement-pane'
import { ModelPane, ModelTextFreePanel } from './model-pane'
import { modelSessionKey } from '../../lib/model-session'
import { useModelText } from './use-model-text'
import { ReviewEmptyPanel } from './review-empty-panel'
import { ReviewPane } from './review-pane'
import { TopBar } from './top-bar'
import { useDocumentSession } from './use-document-session'
import { useFeedbackRun } from './use-feedback-run'
import { useReviewUi } from './use-review-ui'
import { WritingStatusBar } from './writing-status-bar'

export interface StudioSurfaceProps {
  profile: ProfileSettings
  /** `用这篇`: #26 reads this to open the prefilled new-document panel. */
  pendingTopic?: TopicHandoff | null
  /** #26 calls this once the prefilled panel is open. */
  onTopicHandoffHandled?: () => void
  /** A history row's pick: open that document instead of the newest draft. */
  pendingDocumentId?: string | null
  /** Called once the pending document has been opened. */
  onDocumentHandoffHandled?: () => void
  /** Topics' `范文` (ADR-0011): open this topic on the Model text tab. */
  pendingModel?: ModelTextHandoff | null
  /** Called once the pending model handoff has been consumed. */
  onModelHandoffHandled?: () => void
  /** Topics' `自拟题目`: open the new-document panel in own-topic mode. */
  pendingOwnTopic?: boolean
  onOwnTopicHandled?: () => void
  onNavigate: (surface: SurfaceId) => void
  /** `检查连接` → Settings › 模型与连接, focused by the failure kind. */
  onCheckConnection?: (kind?: RunFailureKind) => void
  /** A one-shot request from an explicit navigation to Writing. */
  focusRequest?: number
  onFocusConsumed?: () => void
  /** A fresh clean check for this profile; shown over the workspace below the top bar. */
  cleanCheckNonce?: number | null
  onCleanCheckDone?: () => void
}

/**
 * The writing surface has three explicit shapes (docs/design/feedback-studio.md):
 *
 * - write mode: one manuscript column, no inspector;
 * - correctness: immutable marked text plus the issue inspector;
 * - improvement: original and goal-level exemplar in two columns, with a
 *   collapsible teaching-notes strip.
 *
 * Main is the only durable copy of the document. A feedback run belongs to
 * main's per-document registry, so switching surfaces or profiles never
 * cancels it; this tree rehydrates on the way back.
 */
export function StudioSurface({
  profile,
  pendingTopic = null,
  onTopicHandoffHandled,
  pendingDocumentId = null,
  onDocumentHandoffHandled,
  pendingModel = null,
  onModelHandoffHandled,
  pendingOwnTopic = false,
  onOwnTopicHandled,
  onNavigate,
  onCheckConnection,
  focusRequest = 0,
  onFocusConsumed,
  cleanCheckNonce = null,
  onCleanCheckDone
}: StudioSurfaceProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const session = useDocumentSession(profile.id)
  const runSession = useFeedbackRun(profile.id, session.document?.id ?? null, () => {
    void session.refresh()
  })
  const run = runSession.run
  const runMode = run?.mode ?? 'correctness'
  const feedbackHydrated = runSession.hydrated
  const running = run?.status === 'running'
  const documentId = session.document?.id ?? null

  const [panelOpen, setPanelOpen] = useState(false)
  const [prefill, setPrefill] = useState<NewDocumentPrefill | null>(null)
  const [createdDocumentId, setCreatedDocumentId] = useState<string | null>(null)
  const [editorFocusToken, setEditorFocusToken] = useState(0)
  const [storedReviewSession, setStoredReviewSession] = useState(() =>
    initialReviewSession(documentId)
  )
  const [seenState, setSeenState] = useState<{
    key: string | null
    counts: Readonly<Record<string, number>> | null
  }>({ key: null, counts: null })
  const [announcement, setAnnouncement] = useState<{ text: string; nonce: number } | null>(null)
  /** A draft-less model topic (Topics `范文` with no document yet, ADR-0011). */
  const [modelOnlyTopic, setModelOnlyTopic] = useState<{
    profileId: string
    topic: TopicDocumentBlock
    targetWords: number
  } | null>(null)
  const [focusCardToken, setFocusCardToken] = useState(0)
  const [scrollCardToken, setScrollCardToken] = useState(0)
  const [scrollMarkToken, setScrollMarkToken] = useState(0)
  const previousReviewId = useRef<string | null>(null)
  /** The settled run already adopted into the review session. */
  const adoptedRunRef = useRef<string | null>(null)
  /** The handoff object already consumed; App keeps it until the panel closes. */
  const handledTopicRef = useRef<TopicHandoff | null>(null)
  /** A dismissed handoff stays closed even before App clears the prop. */
  const [dismissedTopic, setDismissedTopic] = useState<TopicHandoff | null>(null)
  /** The history pick already opened; its effect must not run twice. */
  const handledDocumentRef = useRef<string | null>(null)
  const announceNonce = useRef(0)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  const openDocument = session.open
  const ui = useReviewUi(documentId)
  const { activeIssueId, categoryFilter, showAllMarks, update: updateReviewUi } = ui
  const gate = session.document
    ? documentGate(session.document.meta.targetWords, session.wordCount)
    : null

  // Cancel is the only actionable surface control while a review streams.
  useEffect(() => {
    if (running) cancelButtonRef.current?.focus()
  }, [running])

  // A newly opened document starts in Writing with the correctness task
  // remembered; the newest saved version never seeds the action intent.
  const latestSavedVersion = session.document?.versions.at(-1)
  const reviewSession =
    storedReviewSession.documentId === documentId
      ? storedReviewSession
      : initialReviewSession(documentId)
  const mode = reviewSession.mode
  /** The workspace is explicit; Writing is never inferred from a closed report. */
  const workspace = reviewSession.workspace
  const reviewWorkspace = workspace !== 'writing'
  /** While a run is live, its own mode owns the loading copy and the switch. */
  const activeMode = running ? runMode : mode
  const dispatchReview = useCallback(
    (action: ReviewSessionAction): void => {
      setStoredReviewSession((current) =>
        reviewSessionReducer(
          current.documentId === documentId ? current : initialReviewSession(documentId),
          action
        )
      )
    },
    [documentId]
  )
  const settledRunVersionId =
    run && (run.status === 'settled' || run.status === 'settled-empty')
      ? run.documentVersionId
      : null
  const versions = session.document?.versions ?? []
  const modeVersions = versions.filter((version) => reviewModeOf(version) === mode)
  const settledVersionId = runMode === mode ? settledRunVersionId : null
  const reviewVersionId = resolveReportVersionId(modeVersions, reviewSession, settledVersionId)
  const reviewVersion = modeVersions.find((version) => version.id === reviewVersionId) ?? null
  const presentation = reviewPresentation(reviewVersion, {
    snapshotOpen: reviewSession.snapshotOpen,
    running,
    runFailed: run?.status === 'failed' && runMode === mode
  })
  const reviewing = presentation.reviewing && reviewVersion !== null
  const reviewUnavailable = presentation.unavailable
  const correctnessVersion =
    reviewVersion !== null && reviewModeOf(reviewVersion) === 'correctness' ? reviewVersion : null
  const currentRun = running || runMode === mode ? run : null
  const defaultIssueId = correctnessVersion
    ? (orderIssues(correctnessVersion.issues)[0]?.id ?? null)
    : null
  const effectiveActiveIssueId =
    activeIssueId && correctnessVersion?.issues.some((issue) => issue.id === activeIssueId)
      ? activeIssueId
      : defaultIssueId
  const seenKey = correctnessVersion
    ? `${correctnessVersion.id}:${correctnessVersion.reviewedAt}:${correctnessVersion.issues
        .map((issue) => issue.id)
        .join(',')}`
    : null
  // A read for an older version never leaks onto the snapshot now being read.
  const seenCounts = seenState.key === seenKey ? seenState.counts : null

  const announce = useCallback((text: string): void => {
    announceNonce.current += 1
    setAnnouncement({ text, nonce: announceNonce.current })
  }, [])

  // The Model text tab's topic (ADR-0011): a draft-less Topics handoff
  // supplies the topic until a document is created from it, a profile switch
  // drops it, or another handoff replaces it — so it wins over whatever
  // document the session auto-loaded. Otherwise the open document's stored
  // topic supplies it; a free document has neither.
  const documentTopic = session.document?.meta.topic ?? null
  const draftlessTopic =
    modelOnlyTopic && modelOnlyTopic.profileId === profile.id ? modelOnlyTopic.topic : null
  const draftlessTargetWords =
    modelOnlyTopic && modelOnlyTopic.profileId === profile.id ? modelOnlyTopic.targetWords : null
  const effectiveModelTopic = draftlessTopic ?? documentTopic
  const effectiveModelTarget =
    draftlessTopic && draftlessTopic.key !== documentTopic?.key
      ? (draftlessTargetWords ?? 120)
      : (session.document?.meta.targetWords ?? draftlessTargetWords ?? 120)
  const modelHandle = useModelText({
    profileId: profile.id,
    topic: effectiveModelTopic,
    targetWords: effectiveModelTarget,
    onAnnounce: announce
  })
  const modelRunning = modelHandle.running

  // A run that settles during this mount opens its snapshot once and reveals
  // the mode it belongs to. A rehydrated settled run is only a read: it may
  // restore state, but it never pops a workspace open under the learner.
  useEffect(() => {
    if (!settledRunVersionId || !run) return
    if (
      !shouldAutoOpenSettledRun({
        runId: run.runId,
        status: run.status,
        freshRunId: runSession.freshSettledRunId,
        adoptedRunId: adoptedRunRef.current
      })
    ) {
      return
    }
    adoptedRunRef.current = run.runId
    dispatchReview({ type: 'settled', versionId: settledRunVersionId, mode: runMode })
  }, [dispatchReview, run, runMode, runSession.freshSettledRunId, settledRunVersionId])

  function openNewDocument(next: NewDocumentPrefill | null = null): void {
    setDismissedTopic(pendingTopic)
    setPrefill(next)
    setPanelOpen(true)
  }

  // A topic handoff that is not started yet renders the prefilled panel
  // directly from the prop, so no effect has to copy it into local state.
  const pendingPrefill =
    pendingTopic && !pendingTopic.existingDocumentId && pendingTopic !== dismissedTopic
      ? pendingTopic.prefill
      : null
  const panelPrefill = panelOpen ? prefill : pendingPrefill
  const panelVisible = panelOpen || pendingPrefill !== null
  const focusAction = editorFocusAction({
    session: session.status,
    hasDocument: session.document !== null,
    feedbackHydrated,
    reviewing: reviewing || reviewWorkspace,
    running,
    panelVisible
  })

  // The editor consumes a request when it is the surface that won. Anything
  // else (review, a run, a panel) consumes it without moving the caret.
  useEffect(() => {
    if (focusRequest === 0 || focusAction !== 'drop' || !onFocusConsumed) return
    onFocusConsumed()
  }, [focusAction, focusRequest, onFocusConsumed])

  // `继续写` opens the started document directly; App keeps the handoff until
  // this runs once, then clears it above.
  useEffect(() => {
    if (!pendingTopic?.existingDocumentId) return
    if (handledTopicRef.current === pendingTopic) return
    handledTopicRef.current = pendingTopic
    void openDocument(pendingTopic.existingDocumentId)
    onTopicHandoffHandled?.()
  }, [onTopicHandoffHandled, openDocument, pendingTopic])

  // A history row opens that document instead of the newest draft. The
  // session's own token guard discards the newest-draft load still in flight.
  useEffect(() => {
    if (!pendingDocumentId) return
    if (handledDocumentRef.current === pendingDocumentId) return
    handledDocumentRef.current = pendingDocumentId
    // Opening a document from History ends any draft-less model hold: the
    // opened document's own topic now supplies the Model text tab.
    setModelOnlyTopic(null)
    void openDocument(pendingDocumentId)
    onDocumentHandoffHandled?.()
  }, [onDocumentHandoffHandled, openDocument, pendingDocumentId])

  // Topics' `范文` (ADR-0011): open the started document when one exists, or
  // hold the snapshot draft-less. Either way the studio lands on Model text
  // and no document is created for the tap itself.
  const handledModelRef = useRef<ModelTextHandoff | null>(null)
  // The handoff lands on Model text only once the session has settled on the
  // intended document (the started one, or the newest draft for draft-less):
  // dispatching against the pre-load document id would be discarded when the
  // load resolves, because the derived session re-keys to Writing.
  const modelLandingRef = useRef<{ documentId: string | null } | null>(null)
  useEffect(() => {
    if (!pendingModel) return
    if (handledModelRef.current === pendingModel) return
    handledModelRef.current = pendingModel
    modelLandingRef.current = { documentId: pendingModel.documentId ?? null }
    // A started document supplies the topic itself; only a draft-less
    // handoff is held as a snapshot.
    setModelOnlyTopic(
      pendingModel.documentId
        ? null
        : {
            profileId: profile.id,
            topic: pendingModel.topic,
            targetWords: pendingModel.targetWords
          }
    )
    if (pendingModel.documentId) {
      void openDocument(pendingModel.documentId)
    }
    onModelHandoffHandled?.()
  }, [onModelHandoffHandled, openDocument, pendingModel, profile.id])

  useEffect(() => {
    const landing = modelLandingRef.current
    if (!landing) return
    const failed = session.status === 'error'
    const ready =
      session.status === 'ready' &&
      (landing.documentId === null || session.document?.id === landing.documentId)
    if (!ready && !failed) return
    modelLandingRef.current = null
    if (ready) dispatchReview({ type: 'show-model' })
  }, [session.status, session.document?.id, dispatchReview, pendingModel])

  // A profile switch drops a draft-less hold (ADR-0011): it must not
  // resurrect when the learner switches back.
  const profileIdRef = useRef(profile.id)
  useEffect(() => {
    if (profileIdRef.current === profile.id) return
    profileIdRef.current = profile.id
    setModelOnlyTopic(null)
    modelLandingRef.current = null
  }, [profile.id])

  // Topics' `自拟题目`: open the extended panel once.
  const handledOwnTopicRef = useRef(false)
  useEffect(() => {
    if (!pendingOwnTopic) {
      handledOwnTopicRef.current = false
      return
    }
    if (handledOwnTopicRef.current) return
    handledOwnTopicRef.current = true
    setDismissedTopic(pendingTopic)
    setPrefill({ ownTopic: {} })
    setPanelOpen(true)
    onOwnTopicHandled?.()
  }, [onOwnTopicHandled, pendingOwnTopic, pendingTopic])

  const handleEditorFocus = useCallback((): void => {
    setEditorFocusToken(0)
    onFocusConsumed?.()
  }, [onFocusConsumed])

  function closePanel(): void {
    setDismissedTopic(pendingTopic)
    setPanelOpen(false)
    setPrefill(null)
    onTopicHandoffHandled?.()
  }

  async function createDocument(submission: NewDocumentSubmission): Promise<void> {
    const created = submission.ownTopic
      ? await session.createFromOwnTopic({
          ...(submission.ownTopic.title !== undefined ? { title: submission.ownTopic.title } : {}),
          prompt: submission.ownTopic.prompt,
          targetWords: submission.ownTopic.targetWords
        })
      : submission.topic
        ? await session.openOrCreateFromTopic({
            title: submission.draft.title,
            targetWords: submission.draft.targetWords,
            candidate: submission.topic.candidate,
            generatedAt: submission.topic.generatedAt
          })
        : await session.create(submission.draft)
    setCreatedDocumentId(created.id)
    // The new document owns the studio now; a draft-less model topic is done.
    setModelOnlyTopic(null)
    setEditorFocusToken((token) => token + 1)
    closePanel()
  }

  async function startRun(nextMode: ReviewMode, reason?: string): Promise<void> {
    if (!session.document || modelRunning) return
    const previous = session.document.versions
      .filter((version) => reviewModeOf(version) === nextMode)
      .at(-1)
    previousReviewId.current = previous?.id ?? null
    dispatchReview({ type: 'start-run', mode: nextMode })
    updateReviewUi({ activeIssueId: null, categoryFilter: null })
    // Main reviews its persisted copy, so the last keystroke must land first.
    await session.flush()
    await runSession.start(nextMode, reason)
  }

  async function cancelRun(): Promise<void> {
    await runSession.cancel()
    const previous = previousReviewId.current
    if (
      previous &&
      documentId &&
      session.document?.versions.some((version) => version.id === previous)
    ) {
      dispatchReview({ type: 'cancel-run', versionId: previous, mode: runMode })
      updateReviewUi({ activeIssueId: null, categoryFilter: null })
    } else {
      dispatchReview({ type: 'cancel-run', versionId: null, mode: runMode })
    }
  }

  function backToWriting(): void {
    dispatchReview({ type: 'back-to-writing' })
    previousReviewId.current = null
    setEditorFocusToken((token) => token + 1)
  }

  function selectVersion(versionId: string): void {
    if (!session.document || !documentId) return
    const version = session.document.versions.find((entry) => entry.id === versionId)
    if (!version) return
    const selectedMode = reviewModeOf(version)
    // The whole snapshot swaps together: text, marks, cards, summary, level.
    dispatchReview({ type: 'select-version', versionId, mode: selectedMode })
    updateReviewUi({ activeIssueId: null, categoryFilter: null })
    announce(
      selectedMode === 'improvement'
        ? t('improvement.announceVersion', {
            version: versionLabel(session.document.versions, versionId) ?? '',
            count: version.improvement?.notesL1.length ?? 0
          })
        : t('feedback.announceVersion', {
            version: versionLabel(session.document.versions, versionId) ?? '',
            count: version.issues.length
          })
    )
  }

  function changeMode(next: ReviewMode | 'model' | 'writing'): void {
    if (running || modelRunning) return
    if (next === 'writing') {
      backToWriting()
      return
    }
    if (next === 'model') {
      dispatchReview({ type: 'show-model' })
      return
    }
    const nextVersions = versions.filter((version) => reviewModeOf(version) === next)
    const latest = nextVersions.at(-1)
    updateReviewUi({ activeIssueId: null, categoryFilter: null })
    // A tab click always selects that workspace, including the mode already
    // remembered after 写作. A saved result opens; no result shows the empty
    // mode panel and waits for the explicit action in the docbar or panel.
    dispatchReview({ type: 'change-mode', mode: next, versionId: latest?.id ?? null })
    if (latest) {
      announce(
        next === 'improvement'
          ? t('improvement.announceVersion', {
              version: versionLabel(versions, latest.id) ?? '',
              count: latest.improvement?.notesL1.length ?? 0
            })
          : t('feedback.announceVersion', {
              version: versionLabel(versions, latest.id) ?? '',
              count: latest.issues.length
            })
      )
    }
  }

  const activate = useCallback(
    (issueId: string, source: 'mark' | 'card' | 'queue'): void => {
      const issue = correctnessVersion?.issues.find((entry) => entry.id === issueId)
      if (!issue || !correctnessVersion) return
      // A selection outside the active chip filter snaps the card list to 全部.
      updateReviewUi({
        activeIssueId: issueId,
        categoryFilter: categoryFilterAfterSelection(categoryFilter, issue)
      })
      // Every selection centers both sides: the card list and the marked text.
      setScrollCardToken((token) => token + 1)
      setScrollMarkToken((token) => token + 1)
      if (source === 'mark' || source === 'queue') {
        setFocusCardToken((token) => token + 1)
      }

      const ordered = orderIssues(correctnessVersion.issues)
      announce(
        t('feedback.announceIssue', {
          index: ordered.findIndex((entry) => entry.id === issue.id) + 1,
          total: ordered.length,
          category: issue.category
        })
      )
    },
    [announce, categoryFilter, correctnessVersion, t, updateReviewUi]
  )

  useEffect(() => {
    if (!correctnessVersion || !documentId || !seenKey || reviewUnavailable) return
    let active = true
    void window.sema.journal
      .seenCounts({
        profileId: profile.id,
        documentId,
        documentVersionId: correctnessVersion.id
      })
      .then((counts) => {
        if (active) setSeenState({ key: seenKey, counts })
      })
      .catch(() => {
        if (active) setSeenState({ key: seenKey, counts: null })
      })
    return () => {
      active = false
    }
    // seenKey changes when an unchanged re-run replaces the report with new ids.
  }, [correctnessVersion, documentId, profile.id, reviewUnavailable, seenKey])

  useEffect(() => {
    if (!reviewing || running || !correctnessVersion) return
    const ordered = orderIssues(correctnessVersion.issues)
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = reviewKeyAction(event, event.target)
      if (!action) return
      event.preventDefault()
      const index = ordered.findIndex((issue) => issue.id === effectiveActiveIssueId)
      const next = ordered[index + (action === 'next' ? 1 : -1)]
      if (next) activate(next.id, 'queue')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [effectiveActiveIssueId, correctnessVersion, reviewing, running, activate])

  const failure = run?.status === 'failed' && runMode === mode ? run.failure : null
  const failureText = failure ? failureCopy(failure, i18n.language) : null
  // A selected review mode with no displayable result is its own workspace:
  // it never falls back to the live editor, and it never auto-starts a call.
  const emptyMode: ReviewMode | null =
    !reviewing &&
    !running &&
    failure === null &&
    !reviewUnavailable &&
    modeVersions.length === 0 &&
    session.status === 'ready' &&
    session.document !== null &&
    (workspace === 'correctness' || workspace === 'improvement')
      ? workspace
      : null

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <p className="sr-only" role="status" aria-live="polite">
        <span key={announcement?.nonce ?? 'idle'}>{announcement?.text ?? ''}</span>
      </p>

      <TopBar
        document={session.document}
        onNewDocument={() => openNewDocument()}
        running={running || modelRunning}
        currentVersionId={reviewVersion?.id ?? latestSavedVersion?.id ?? null}
        targetLanguage={profile.targetLanguage}
        onSelectVersion={selectVersion}
        workspace={workspace}
        onModeChange={changeMode}
        onBackToWriting={backToWriting}
      />

      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        aria-busy={running || undefined}
      >
        {workspace === 'model' ? (
          effectiveModelTopic ? (
            <ModelPane
              key={modelSessionKey(profile.id, effectiveModelTopic.key)}
              profile={profile}
              topic={effectiveModelTopic}
              hasDocument={
                documentTopic !== null &&
                session.document !== null &&
                documentTopic.key === effectiveModelTopic.key
              }
              onUseTopic={() =>
                openNewDocument({
                  title: effectiveModelTopic.title,
                  targetWords: effectiveModelTarget,
                  topic: {
                    candidate: topicBlockToCandidate(
                      effectiveModelTopic,
                      effectiveModelTarget,
                      targetUnit(profile.targetLanguage)
                    ),
                    generatedAt: effectiveModelTopic.generatedAt
                  }
                })
              }
              onAnnounce={announce}
              onCheckConnection={onCheckConnection}
              handle={modelHandle}
            />
          ) : session.status === 'loading' ? (
            <div className="grid min-h-0 flex-1 place-items-center px-6">
              <p className="text-[12.5px] text-ink-3">{t('documents.loading')}</p>
            </div>
          ) : (
            <ModelTextFreePanel
              onGoToTopics={() => {
                setModelOnlyTopic(null)
                onNavigate('topics')
              }}
            />
          )
        ) : reviewing && reviewVersion ? (
          reviewModeOf(reviewVersion) === 'improvement' ? (
            <ImprovementPane
              key={reviewVersion.id}
              document={session.document!}
              version={reviewVersion}
              profile={profile}
              blocked={gate !== null && !gate.met}
              onAnnounce={announce}
              onImproveAgain={(reason) => void startRun('improvement', reason)}
              onRegenerate={(reason) => void startRun('improvement', reason)}
            />
          ) : (
            <div className="flex min-h-0 flex-1 overflow-hidden max-[620px]:flex-col">
              <div
                className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                data-editor-pane=""
              >
                <ReviewPane
                  document={session.document!}
                  version={reviewVersion}
                  profile={profile}
                  activeIssueId={effectiveActiveIssueId}
                  showAllMarks={showAllMarks}
                  scrollMarkToken={scrollMarkToken}
                  onActivate={(issueId) => activate(issueId, 'mark')}
                />
              </div>
              <InspectorPane
                document={session.document}
                wordCount={session.wordCount}
                run={currentRun}
                version={reviewVersion}
                profileId={profile.id}
                documentId={documentId}
                l1={profile.l1}
                targetLanguage={profile.targetLanguage}
                activeIssueId={effectiveActiveIssueId}
                categoryFilter={categoryFilter}
                onCategoryFilter={(category) => updateReviewUi({ categoryFilter: category })}
                seenCounts={seenCounts}
                showAllMarks={showAllMarks}
                onToggleMarks={() => updateReviewUi({ showAllMarks: !showAllMarks })}
                focusCardToken={focusCardToken}
                scrollCardToken={scrollCardToken}
                onActivate={(issueId, source) => activate(issueId, source)}
                onStart={() => void startRun('correctness')}
                onCheckConnection={(kind) => onCheckConnection?.(kind)}
                onRefreshDocument={() => void session.refresh()}
              />
            </div>
          )
        ) : emptyMode ? (
          <ReviewEmptyPanel
            mode={emptyMode}
            targetLanguage={profile.targetLanguage}
            unit={session.document?.meta.unit ?? 'word'}
            blocked={gate !== null && !gate.met ? gate : null}
            onStart={() => void startRun(emptyMode)}
          />
        ) : (
          <div
            className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            data-editor-pane=""
          >
            {failure && failureText && (
              <div className="shrink-0 border-b border-line bg-panel px-4 py-2.5 max-[760px]:px-3">
                <div className="mx-auto flex max-w-[680px] flex-wrap items-baseline gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-caption font-medium text-feedback">{failureText.headline}</p>
                    <p className="mt-0.5 text-[11px] leading-[1.7] text-ink-2">
                      {failureText.sentence}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {failureActions(failure.kind).map((action, index) =>
                      action === 'retry' ? (
                        <Button
                          key={action}
                          variant={index === 0 ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => void startRun(runMode)}
                        >
                          {t('feedback.retry')}
                        </Button>
                      ) : (
                        <Button
                          key={action}
                          variant={index === 0 ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => onCheckConnection?.(failure.kind)}
                        >
                          {t('feedback.checkConnection')}
                        </Button>
                      )
                    )}
                  </div>
                </div>
              </div>
            )}

            {!failure && reviewUnavailable && reviewVersion && (
              <div className="shrink-0 border-b border-line bg-panel px-4 py-2.5 max-[760px]:px-3">
                <div className="mx-auto flex max-w-[680px] flex-wrap items-baseline gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-caption font-medium text-ink">
                      {t('feedback.unavailableTitle')}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-[1.7] text-ink-2">
                      {t('feedback.unavailableBody')}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => void startRun(activeMode)}>
                    {t('feedback.checkAgain')}
                  </Button>
                </div>
              </div>
            )}

            <div
              className={cn(
                'flex min-h-0 flex-1 flex-col overflow-hidden',
                // The editor dims while it is read-only; text stays selectable
                // and copyable because the overlay below ignores pointer input.
                running && 'opacity-45'
              )}
            >
              {session.status === 'loading' && (
                <div className="grid min-w-0 flex-1 place-items-center px-6">
                  <p className="text-[12.5px] text-ink-3">{t('documents.loading')}</p>
                </div>
              )}

              {session.status === 'error' && (
                <div className="grid min-w-0 flex-1 place-items-center px-6">
                  <div className="text-center">
                    <p className="mb-3 text-[12.5px] text-ink-3">{t('documents.loadError')}</p>
                    <Button variant="outline" size="sm" onClick={session.reload}>
                      {t('connection.retry')}
                    </Button>
                  </div>
                </div>
              )}

              {session.status === 'ready' && session.document && (
                <EditorPane
                  key={`${profile.id}:${session.document.id}`}
                  document={session.document}
                  profile={profile}
                  focusToken={editorFocusToken + focusRequest}
                  focusReady={focusAction === 'focus'}
                  onFocusConsumed={handleEditorFocus}
                  topicExpanded={createdDocumentId === session.document.id}
                  readOnly={running}
                  onChange={session.updateWorking}
                />
              )}

              {session.status === 'ready' && !session.document && (
                <section
                  aria-label={t('editor.label')}
                  className="quiet-scroll grid min-w-0 flex-1 place-items-center overflow-y-auto px-6 py-10"
                >
                  <div className="w-full max-w-[520px] rounded-token border border-dashed border-line-strong px-6 py-9 text-center">
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button onClick={() => openNewDocument()}>{t('studio.startFirst')}</Button>
                      <Button variant="outline" onClick={() => openNewDocument()}>
                        {t('documents.newDocument')}
                      </Button>
                      <button
                        type="button"
                        className="px-1 text-[12.5px] text-ink-3 underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                        onClick={() => onNavigate('topics')}
                      >
                        {t('documents.goToTopics')}
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </div>

            {running && (
              <div
                className="surface-overlay pointer-events-none absolute inset-0 z-50 flex items-center justify-center px-6 py-6"
                data-readonly="true"
                aria-busy="true"
              >
                <div
                  data-review-dialog=""
                  className="pointer-events-auto relative z-50 w-full max-w-[360px] rounded-token border border-line-strong bg-card px-5 py-4 text-center shadow-[var(--shadow-panel)]"
                >
                  <div className="run-hairline" aria-hidden="true" />
                  <p className="mt-3 text-control font-medium text-ink">
                    {activeMode === 'improvement'
                      ? t('improvement.generating')
                      : t('feedback.reviewing')}
                  </p>
                  {activeMode === 'correctness' && (run?.issuesReceived ?? 0) > 0 && (
                    <p className="mt-1 text-micro tabular-nums text-ink-3">
                      {t('feedback.reviewingCount', { count: run?.issuesReceived ?? 0 })}
                    </p>
                  )}
                  {run?.slow && (
                    <p className="mt-1 text-label leading-[1.8] text-ink-3">{t('feedback.slow')}</p>
                  )}
                  <button
                    ref={cancelButtonRef}
                    type="button"
                    className="mt-3 rounded-token border border-line-strong px-3 py-1.5 text-caption text-ink transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                    onClick={() => void cancelRun()}
                  >
                    {t('feedback.cancel')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {workspace === 'writing' &&
          !reviewing &&
          session.status === 'ready' &&
          session.document && (
            <div className={cn('shrink-0', running && 'opacity-45')}>
              <WritingStatusBar
                wordCount={session.wordCount}
                targetWords={session.document.meta.targetWords}
                unit={session.document.meta.unit}
                targetLanguage={profile.targetLanguage}
                kind={session.document.meta.kind}
                blocked={gate !== null && !gate.met ? gate : null}
                running={running}
                onCheckErrors={() => void startRun('correctness')}
                onImproveToGoalLevel={() => void startRun('improvement')}
              />
            </div>
          )}

        {cleanCheckNonce != null && onCleanCheckDone && (
          <CongratsView key={cleanCheckNonce} onDone={onCleanCheckDone} />
        )}
      </div>

      {panelVisible && (
        <NewDocumentPanel
          profile={profile}
          prefill={panelPrefill}
          onClose={closePanel}
          onGoToTopics={() => {
            closePanel()
            onNavigate('topics')
          }}
          onCreate={createDocument}
        />
      )}
    </div>
  )
}
