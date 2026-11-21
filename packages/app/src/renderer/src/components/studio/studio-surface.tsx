import type { DocumentCreateDraft, ProfileSettings } from '@sema/shared'
import { useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SurfaceId } from '../../lib/shell'
import { documentGate } from '../../lib/documents'
import { orderIssues } from '../../lib/review'
import { Button } from '../ui/button'
import { EditorPane } from './editor-pane'
import { InspectorPane } from './inspector-pane'
import { NewDocumentPanel, type NewDocumentPrefill } from './new-document-panel'
import { ReviewPane } from './review-pane'
import { TopBar } from './top-bar'
import { useDocumentSession } from './use-document-session'
import { useFeedbackRun } from './use-feedback-run'

export interface StudioSurfaceProps {
  profile: ProfileSettings
  onNavigate: (surface: SurfaceId) => void
  /** `检查连接` → Settings › 模型与连接. */
  onCheckConnection?: () => void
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
  onNavigate,
  onCheckConnection
}: StudioSurfaceProps): JSX.Element {
  const { t } = useTranslation()
  const session = useDocumentSession(profile.id)
  const runSession = useFeedbackRun(profile.id, session.document?.id ?? null, () => {
    void session.refresh()
  })
  const run = runSession.run
  const running = run?.status === 'running'

  const [panelOpen, setPanelOpen] = useState(false)
  const [prefill, setPrefill] = useState<NewDocumentPrefill | null>(null)
  const [autoFocusId, setAutoFocusId] = useState<string | null>(null)
  const [reviewOverride, setReviewOverride] = useState<{
    documentId: string
    versionId: string
  } | null>(null)
  const [dismissedRunId, setDismissedRunId] = useState<string | null>(null)
  const [activeIssueId, setActiveIssueId] = useState<string | null>(null)
  const [focusCardToken, setFocusCardToken] = useState(0)
  const [scrollMarkToken, setScrollMarkToken] = useState(0)
  const previousReviewId = useRef<string | null>(null)

  const documentId = session.document?.id ?? null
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

  function openNewDocument(next: NewDocumentPrefill | null = null): void {
    setPrefill(next)
    setPanelOpen(true)
  }

  async function createDocument(draft: DocumentCreateDraft): Promise<void> {
    const created = await session.create(draft)
    setAutoFocusId(created.id)
    setPanelOpen(false)
    setPrefill(null)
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
    setActiveIssueId(null)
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
      setActiveIssueId(null)
    }
  }

  function backToWriting(): void {
    setDismissedRunId(run?.runId ?? null)
    setReviewOverride(null)
    setActiveIssueId(null)
    previousReviewId.current = null
  }

  function activate(issueId: string, source: 'mark' | 'card' | 'queue'): void {
    setActiveIssueId(issueId)
    if (source === 'mark') setFocusCardToken((token) => token + 1)
    else setScrollMarkToken((token) => token + 1)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <TopBar
        document={session.document}
        gate={gate}
        onNewDocument={() => openNewDocument()}
        running={running}
        reviewing={reviewing}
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
            autoFocus={autoFocusId === session.document.id}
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
          activeIssueId={effectiveActiveIssueId}
          focusCardToken={focusCardToken}
          onActivate={(issueId, source) => activate(issueId, source)}
          onStart={() => void startRun()}
          onCheckConnection={() => onCheckConnection?.()}
        />
      </div>

      {panelOpen && (
        <NewDocumentPanel
          profile={profile}
          prefill={prefill}
          onClose={() => {
            setPanelOpen(false)
            setPrefill(null)
          }}
          onGoToTopics={() => {
            setPanelOpen(false)
            setPrefill(null)
            onNavigate('topics')
          }}
          onCreate={createDocument}
        />
      )}
    </div>
  )
}
