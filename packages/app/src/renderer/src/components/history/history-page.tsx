import { proseAttributes, type DocumentSummary, type ProfileSettings } from '@sema/shared'
import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { unitLabel } from '../../lib/documents'
import { journalDate } from '../../lib/journal'
import { copyLanguageFor } from '../../lib/languages'
import { Button } from '../ui/button'
import { PageHeader, PageSurface } from '../shell/page-shell'

export interface HistoryPageProps {
  profile: ProfileSettings
  /** A row hands its id to the writing surface, which opens the document. */
  onOpenDocument: (documentId: string) => void
  /** The empty state's exit into the writing surface. */
  onStartWriting: () => void
}

/**
 * 写作记录: one row per document on this profile, newest `updatedAt` first.
 * The list is read from `documents:list` — the same files the writing surface
 * writes — and a row only navigates; editing stays in the studio.
 */
export function HistoryPage({
  profile,
  onOpenDocument,
  onStartWriting
}: HistoryPageProps): JSX.Element {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null)
  const [error, setError] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let active = true
    void window.sema.documents
      .list(profile.id)
      .then((rows) => {
        if (active) {
          setDocuments(rows)
          setError(false)
        }
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => {
      active = false
    }
  }, [profile.id, reloadToken])

  return (
    <HistoryList
      profile={profile}
      documents={documents}
      error={error}
      onOpen={onOpenDocument}
      onStartWriting={onStartWriting}
      onRetry={() => {
        setDocuments(null)
        setError(false)
        setReloadToken((token) => token + 1)
      }}
    />
  )
}

export interface HistoryListProps {
  profile: ProfileSettings
  /** Newest first from `documents:list`; null while the read is in flight. */
  documents: DocumentSummary[] | null
  error: boolean
  onOpen: (documentId: string) => void
  onStartWriting: () => void
  onRetry: () => void
}

/** The page body without the read, so its markup is testable statically. */
export function HistoryList({
  profile,
  documents,
  error,
  onOpen,
  onStartWriting,
  onRetry
}: HistoryListProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const locale = copyLanguageFor(i18n.language)
  const target = proseAttributes(profile.targetLanguage)
  // A never-written draft stays resumable in Writing without becoming a History
  // row. A reviewed document remains here even if its current draft is cleared.
  const visibleDocuments =
    documents?.filter((document) => document.wordCount > 0 || document.hasVersions) ?? null

  return (
    <PageSurface>
      <PageHeader title={t('shell.navHistory')} sub={t('history.subtitle')} />

      {documents === null && !error && (
        <p className="text-[12px] text-ink-3">{t('history.loading')}</p>
      )}

      {error && (
        <div className="rounded-token border border-dashed border-line-strong px-6 py-10 text-center">
          <p className="text-[12.5px] leading-[1.8] text-ink-2">{t('history.loadError')}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
            {t('feedback.retry')}
          </Button>
        </div>
      )}

      {visibleDocuments !== null && !error && visibleDocuments.length === 0 && (
        <div className="rounded-token border border-dashed border-line-strong px-6 py-10 text-center">
          <p className="text-[12.5px] leading-[1.8] text-ink-2">{t('history.empty')}</p>
          <Button className="mt-3" onClick={onStartWriting}>
            {t('history.startWriting')}
          </Button>
        </div>
      )}

      {visibleDocuments !== null && !error && visibleDocuments.length > 0 && (
        <ul className="overflow-hidden rounded-token border border-line bg-card">
          {visibleDocuments.map((document) => (
            <li key={document.id} className="border-b border-line last:border-b-0">
              <button
                type="button"
                onClick={() => onOpen(document.id)}
                className="grid w-full grid-cols-[110px_minmax(0,1fr)_16px] items-baseline gap-x-3 gap-y-0.5 px-4 py-3 text-start transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent max-[560px]:grid-cols-[minmax(0,1fr)_16px]"
              >
                <span className="col-start-1 row-start-1 text-[11px] tabular-nums text-ink-3 max-[560px]:col-start-1 max-[560px]:row-start-2 max-[560px]:text-[10.5px]">
                  {journalDate(document.meta.updatedAt, locale)}
                </span>
                <span
                  {...target}
                  className="prose-script col-start-2 row-start-1 min-w-0 truncate text-[13px] leading-[1.5] text-ink max-[560px]:col-start-1 max-[560px]:row-start-1"
                >
                  {document.meta.title}
                </span>
                <span className="col-start-2 row-start-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[10.5px] text-ink-3 max-[560px]:col-start-1 max-[560px]:row-start-3">
                  <span className="rounded-full border border-line px-1.5 text-[10px] leading-[1.6]">
                    {t(`documents.${document.meta.kind}`)}
                  </span>
                  <span className="tabular-nums">
                    {t('history.words', {
                      count: document.wordCount,
                      unit: unitLabel(
                        t,
                        profile.targetLanguage,
                        document.meta.unit,
                        document.wordCount
                      )
                    })}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="col-start-3 row-span-2 row-start-1 self-center text-end text-[13px] text-ink-3 max-[560px]:col-start-2 max-[560px]:row-span-3"
                >
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </PageSurface>
  )
}
