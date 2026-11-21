import type { DocumentCreateDraft, ProfileSettings } from '@sema/shared'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SurfaceId } from '../../lib/shell'
import { documentGate } from '../../lib/documents'
import { Button } from '../ui/button'
import { EditorPane } from './editor-pane'
import { InspectorPane } from './inspector-pane'
import { NewDocumentPanel, type NewDocumentPrefill } from './new-document-panel'
import { TopBar } from './top-bar'
import { useDocumentSession } from './use-document-session'

export interface StudioSurfaceProps {
  profile: ProfileSettings
  onNavigate: (surface: SurfaceId) => void
  /** #20 wires the run; #19 only enables the action once the target is met. */
  onGetFeedback?: () => void
}

/**
 * The writing surface: its own 54px document bar above the two panes. Main is
 * the only durable copy of the document; a surface switch unmounts this tree,
 * so the session flushes the working draft on the way out.
 */
export function StudioSurface({
  profile,
  onNavigate,
  onGetFeedback
}: StudioSurfaceProps): JSX.Element {
  const { t } = useTranslation()
  const session = useDocumentSession(profile.id)
  const [panelOpen, setPanelOpen] = useState(false)
  const [prefill, setPrefill] = useState<NewDocumentPrefill | null>(null)
  const [autoFocusId, setAutoFocusId] = useState<string | null>(null)

  const gate = session.document
    ? documentGate(session.document.meta.targetWords, session.wordCount)
    : null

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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <TopBar
        document={session.document}
        gate={gate}
        onNewDocument={() => openNewDocument()}
        {...(onGetFeedback ? { onGetFeedback } : {})}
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

        {session.status === 'ready' && session.document && (
          <EditorPane
            key={`${profile.id}:${session.document.id}`}
            document={session.document}
            profile={profile}
            wordCount={session.wordCount}
            autoFocus={autoFocusId === session.document.id}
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

        <InspectorPane document={session.document} wordCount={session.wordCount} />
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
