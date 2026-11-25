import type { ProfileSettings, RunFailureKind } from '@sema/shared'
import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SurfaceId } from '../../lib/shell'
import type { TopicHandoff } from '../../lib/topics'
import { documentGate } from '../../lib/documents'
import {
  categoryFilterAfterSelection,
  orderIssues,
  reviewKeyAction,
  versionLabel
} from '../../lib/review'
import { editorFocusAction } from '../../lib/studio-focus'
import { Button } from '../ui/button'
import { EditorPane } from './editor-pane'
import { InspectorPane } from './inspector-pane'
import {
  NewDocumentPanel,
  type NewDocumentPrefill,
  type NewDocumentSubmission
} from './new-document-panel'
import { ReviewPane } from './review-pane'
import { TopBar } from './top-bar'
import { useDocumentSession } from './use-document-session'
import { useFeedbackRun } from './use-feedback-run'
import { useReviewUi } from './use-review-ui'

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
  onNavigate: (surface: SurfaceId) => void
  /** `检查连接` → Settings › 模型与连接, focused by the failure kind. */
  onCheckConnection?: (kind?: RunFailureKind) => void
  /** A one-shot request from an explicit navigation to Writing. */
  focusRequest?: number
  onFocusConsumed?: () => void
}

/**
 * The writing surface: its own 54px document bar above the two panes. Main is
 * the only durable copy of the document; a surface switch unmounts this tree,
 * so the session flushes the working draft on the way out. A feedback run
 * belongs to main's per-document registry, so switching surfaces or profiles
 * never cancels it — this tree rehydrates on the way back.
 */
export function StudioSurface({
  profile,
  pendingTopic = null,
  onTopicHandoffHandled,
  pendingDocumentId = null,
  onDocumentHandoffHandled,
  onNavigate,
  onCheckConnection,
  focusRequest = 0,
  onFocusConsumed
}: StudioSurfaceProps): JSX.Element {
  const { t } = useTranslation()
  const session = useDocumentSession(profile.id)
  const runSession = useFeedbackRun(profile.id, session.document?.id ?? null, () => {
    void session.refresh()
  })
  const run = runSession.run
  const feedbackHydrated = runSession.hydrated
  const running = run?.status === 'running'

  const [panelOpen, setPanelOpen] = useState(false)
  const [prefill, setPrefill] = useState<NewDocumentPrefill | null>(null)
  const [createdDocumentId, setCreatedDocumentId] = useState<string | null>(null)
  const [editorFocusToken, setEditorFocusToken] = useState(0)
  const [reviewOverride, setReviewOverride] = useState<{
    documentId: string
    versionId: string
  } | null>(null)
  const [dismissedRunId, setDismissedRunId] = useState<string | null>(null)
  const [seenState, setSeenState] = useState<{
    key: string | null
    counts: Readonly<Record<string, number>> | null
  }>({ key: null, counts: null })
  const [announcement, setAnnouncement] = useState<{ text: string; nonce: number } | null>(null)
  const [focusCardToken, setFocusCardToken] = useState(0)
  const [scrollCardToken, setScrollCardToken] = useState(0)
  const [scrollMarkToken, setScrollMarkToken] = useState(0)
  const previousReviewId = useRef<string | null>(null)
  /** The handoff object already consumed; App keeps it until the panel closes. */
  const handledTopicRef = useRef<TopicHandoff | null>(null)
  /** A dismissed handoff stays closed even before App clears the prop. */
  const [dismissedTopic, setDismissedTopic] = useState<TopicHandoff | null>(null)
  /** The history pick already opened; its effect must not run twice. */
  const handledDocumentRef = useRef<string | null>(null)
  const announceNonce = useRef(0)

  const documentId = session.document?.id ?? null
  const openDocument = session.open
  const ui = useReviewUi(documentId)
  const {
    activeIssueId,
    categoryFilter,
    showAllMarks,
    update: updateReviewUi,
    reset: resetReviewUi
  } = ui
  const gate = session.document
    ? documentGate(session.document.meta.targetWords, session.wordCount)
    : null

  // Review opens from the settled run itself, so returning to this surface
  // shows the report without a second round of state. 回到写作 dismisses only
  // this run; an explicit restore (cancel of a re-run) wins over it.
  const settledVersionId =
    run &&
    (run.status === 'settled' || run.status === 'settled-empty') &&
    run.runId !== dismissedRunId
      ? run.documentVersionId
      : null
  const overrideVersionId =
    reviewOverride && reviewOverride.documentId === documentId ? reviewOverride.versionId : null
  const reviewVersionId = overrideVersionId ?? settledVersionId
  const reviewVersion =
    session.document?.versions.find((version) => version.id === reviewVersionId) ?? null
  const reviewing = reviewVersion !== null && !running
  const defaultIssueId = reviewVersion ? (orderIssues(reviewVersion.issues)[0]?.id ?? null) : null
  const effectiveActiveIssueId =
    activeIssueId && reviewVersion?.issues.some((issue) => issue.id === activeIssueId)
      ? activeIssueId
      : defaultIssueId
  const seenKey = reviewVersion
    ? `${reviewVersion.id}:${reviewVersion.reviewedAt}:${reviewVersion.issues
        .map((issue) => issue.id)
        .join(',')}`
    : null
  // A read for an older version never leaks onto the snapshot now being read.
  const seenCounts = seenState.key === seenKey ? seenState.counts : null

  const announce = useCallback((text: string): void => {
    announceNonce.current += 1
    setAnnouncement({ text, nonce: announceNonce.current })
  }, [])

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
    reviewing,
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
    void openDocument(pendingDocumentId)
    onDocumentHandoffHandled?.()
  }, [onDocumentHandoffHandled, openDocument, pendingDocumentId])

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
    const created = submission.topic
      ? await session.openOrCreateFromTopic({
          title: submission.draft.title,
          targetWords: submission.draft.targetWords,
          candidate: submission.topic.candidate,
          generatedAt: submission.topic.generatedAt
        })
      : await session.create(submission.draft)
    setCreatedDocumentId(created.id)
    setEditorFocusToken((token) => token + 1)
    closePanel()
  }

  async function startRun(): Promise<void> {
    if (!session.document) return
    if (reviewVersion) previousReviewId.current = reviewVersion.id
    else if (run?.status !== 'failed') previousReviewId.current = null
    // Keep the previous settled report hidden while the new run is starting;
    // the new run has its own id, so this cannot suppress its own report.
    if (run && (run.status === 'settled' || run.status === 'settled-empty')) {
      setDismissedRunId(run.runId)
    }
    setReviewOverride(null)
    updateReviewUi({ activeIssueId: null, categoryFilter: null })
    // Main reviews its persisted copy, so the last keystroke must land first.
    await session.flush()
    await runSession.start()
  }

  async function cancelRun(): Promise<void> {
    await runSession.cancel()
    const previous = previousReviewId.current
    if (
      previous &&
      documentId &&
      session.document?.versions.some((version) => version.id === previous)
    ) {
      setReviewOverride({ documentId, versionId: previous })
      updateReviewUi({ activeIssueId: null, categoryFilter: null })
    }
  }

  function backToWriting(): void {
    setDismissedRunId(run?.runId ?? null)
    setReviewOverride(null)
    resetReviewUi()
    previousReviewId.current = null
    setEditorFocusToken((token) => token + 1)
  }

  function selectVersion(versionId: string): void {
    if (!session.document || !documentId) return
    const version = session.document.versions.find((entry) => entry.id === versionId)
    if (!version) return
    // The whole snapshot swaps together: text, marks, cards, summary, level.
    setReviewOverride({ documentId, versionId })
    updateReviewUi({ activeIssueId: null, categoryFilter: null })
    announce(
      t('feedback.announceVersion', {
        version: versionLabel(session.document.versions, versionId) ?? '',
        count: version.issues.length
      })
    )
  }

  const activate = useCallback(
    (issueId: string, source: 'mark' | 'card' | 'queue'): void => {
      const issue = reviewVersion?.issues.find((entry) => entry.id === issueId)
      if (!issue || !reviewVersion) return
      // A selection outside the active chip filter snaps the card list to 全部.
      updateReviewUi({
        activeIssueId: issueId,
        categoryFilter: categoryFilterAfterSelection(categoryFilter, issue)
      })
      if (source === 'mark') setFocusCardToken((token) => token + 1)
      else if (source === 'queue') {
        // Prev/next move the inspector and the mark together.
        setScrollCardToken((token) => token + 1)
        setScrollMarkToken((token) => token + 1)
      } else setScrollMarkToken((token) => token + 1)

      const ordered = orderIssues(reviewVersion.issues)
      announce(
        t('feedback.announceIssue', {
          index: ordered.findIndex((entry) => entry.id === issue.id) + 1,
          total: ordered.length,
          category: issue.category
        })
      )
    },
    [announce, categoryFilter, reviewVersion, t, updateReviewUi]
  )

  useEffect(() => {
    if (!reviewVersion || !documentId || !reviewing || !seenKey) return
    let active = true
    void window.sema.journal
      .seenCounts({
        profileId: profile.id,
        documentId,
        documentVersionId: reviewVersion.id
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
  }, [documentId, profile.id, reviewVersion, reviewing, seenKey])

  useEffect(() => {
    if (!reviewing || running || !reviewVersion) return
    const ordered = orderIssues(reviewVersion.issues)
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
  }, [effectiveActiveIssueId, reviewVersion, reviewing, running, activate])

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <p className="sr-only" role="status" aria-live="polite">
        <span key={announcement?.nonce ?? 'idle'}>{announcement?.text ?? ''}</span>
      </p>

      <TopBar
        document={session.document}
        gate={gate}
        onNewDocument={() => openNewDocument()}
        running={running}
        reviewing={reviewing}
        currentVersionId={reviewing ? (reviewVersion?.id ?? null) : null}
        targetLanguage={profile.targetLanguage}
        onSelectVersion={selectVersion}
        phase={run?.status ?? 'idle'}
        hasReport={(session.document?.versions.length ?? 0) > 0}
        onStart={() => void startRun()}
        onCancel={() => void cancelRun()}
        onBackToWriting={backToWriting}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden max-[1100px]:flex-col">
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

        {session.status === 'ready' && session.document && reviewing && reviewVersion && (
          <ReviewPane
            document={session.document}
            version={reviewVersion}
            profile={profile}
            activeIssueId={effectiveActiveIssueId}
            showAllMarks={showAllMarks}
            scrollMarkToken={scrollMarkToken}
            onActivate={(issueId) => activate(issueId, 'mark')}
          />
        )}

        {session.status === 'ready' && session.document && !reviewing && (
          <EditorPane
            key={`${profile.id}:${session.document.id}`}
            document={session.document}
            profile={profile}
            wordCount={session.wordCount}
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
            className="grid min-w-0 flex-1 place-items-center overflow-y-auto px-6 py-10"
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

        <InspectorPane
          document={session.document}
          wordCount={session.wordCount}
          run={run}
          version={reviewVersion}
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
          onStart={() => void startRun()}
          onCheckConnection={(kind) => onCheckConnection?.(kind)}
        />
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
