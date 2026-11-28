import {
  canRetryDiscussion,
  discussionMessages,
  failureActions,
  failureCopy,
  proseAttributes,
  type DocumentVersion,
  type Issue,
  type LanguageId,
  type RunFailureKind
} from '@sema/shared'
import { useState, type FormEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/utils'
import { useIssueDiscussion } from './use-discussion'

export interface IssueDiscussionProps {
  profileId: string
  documentId: string
  version: DocumentVersion
  issue: Issue
  l1: LanguageId
  onHide: () => void
  onRefreshDocument: () => void
  onCheckConnection: (kind?: RunFailureKind) => void
}

/**
 * The saved follow-up thread for one issue. It is mounted only after Ask, so
 * the card stays compact; the thread and composer are not always visible. A
 * retry reuses the latest unanswered question and never appends it twice.
 */
export function IssueDiscussion({
  profileId,
  documentId,
  version,
  issue,
  l1,
  onHide,
  onRefreshDocument,
  onCheckConnection
}: IssueDiscussionProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const [draft, setDraft] = useState('')
  const [sendFailed, setSendFailed] = useState(false)
  const { run, start, cancel } = useIssueDiscussion(
    {
      profileId,
      documentId,
      documentVersionId: version.id,
      issueId: issue.id
    },
    onRefreshDocument
  )
  const messages = discussionMessages(version.discussions, issue.id)
  const running = run?.status === 'running'
  const failure = run?.status === 'failed' ? run.failure : null
  const cancelled = run?.status === 'cancelled'
  const retryAvailable = !running && canRetryDiscussion(messages)
  const l1Attrs = proseAttributes(l1)

  async function ask(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const question = draft.trim()
    if (question.length === 0 || running) return
    setSendFailed(false)
    try {
      await start(question)
      setDraft('')
    } catch {
      setSendFailed(true)
    }
  }

  async function retry(): Promise<void> {
    setSendFailed(false)
    try {
      await start()
    } catch {
      setSendFailed(true)
    }
  }

  return (
    <section
      aria-label={t('feedback.discussionAria', { category: issue.category })}
      className="mt-2.5 border-t border-dashed border-line-strong pt-2.5"
    >
      <div className="mb-2 flex items-center gap-2">
        <h4 className="text-micro font-medium tracking-[0.02em] text-ink-3">
          {t('feedback.discussionTitle')}
        </h4>
        <button
          type="button"
          className="ms-auto rounded px-1 py-0.5 text-micro text-ink-3 underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          onClick={onHide}
        >
          {t('feedback.hide')}
        </button>
      </div>

      {messages.length > 0 && (
        <ol className="mb-2.5 flex flex-col gap-2">
          {messages.map((message) => (
            <li key={message.id} className="min-w-0">
              <p className="mb-0.5 text-[9.5px] tracking-[0.02em] text-ink-3">
                {message.role === 'user'
                  ? t('feedback.discussionYou')
                  : t('feedback.discussionTutor')}
              </p>
              <p
                {...l1Attrs}
                className={cn(
                  'prose-script text-caption leading-[1.8] break-words',
                  message.role === 'user' ? 'text-ink-2' : 'text-ink'
                )}
              >
                {message.text}
              </p>
            </li>
          ))}
        </ol>
      )}

      {running && (
        <div className="mb-2 flex items-center gap-2 text-[11px] text-ink-3">
          <span className="h-1 w-1 shrink-0 rounded-full bg-ink-3" aria-hidden="true" />
          <span>{t('feedback.discussionRunning')}</span>
          <button
            type="button"
            className="ms-auto rounded px-1.5 py-0.5 text-micro text-ink-3 hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={() => void cancel()}
          >
            {t('feedback.cancel')}
          </button>
        </div>
      )}

      {failure && !running && (
        <div className="mb-2 border-s-2 border-feedback py-0.5 ps-2.5">
          <p className="text-label font-medium text-feedback">
            {failureCopy(failure, i18n.language).headline}
          </p>
          <p className="mt-0.5 text-[11px] leading-[1.7] text-ink-2">
            {failureCopy(failure, i18n.language).sentence}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {failureActions(failure.kind).map((action) =>
              action === 'retry' ? (
                <button
                  key={action}
                  type="button"
                  disabled={!retryAvailable}
                  className="rounded-token border border-line-strong bg-card px-2 py-1 text-micro text-ink-2 hover:text-ink disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                  onClick={() => void retry()}
                >
                  {t('feedback.retry')}
                </button>
              ) : (
                <button
                  key={action}
                  type="button"
                  className="rounded-token border border-line px-2 py-1 text-micro text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                  onClick={() => onCheckConnection(failure.kind)}
                >
                  {t('feedback.checkConnection')}
                </button>
              )
            )}
          </div>
        </div>
      )}

      {cancelled && !running && (
        <div className="mb-2 flex items-center gap-2 text-[11px] text-ink-3">
          <span>{t('feedback.cancelled')}</span>
          {retryAvailable && (
            <button
              type="button"
              className="rounded px-1.5 py-0.5 text-micro underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              onClick={() => void retry()}
            >
              {t('feedback.retry')}
            </button>
          )}
        </div>
      )}

      {!running && !failure && !cancelled && retryAvailable && (
        <button
          type="button"
          className="mb-2 rounded px-1.5 py-0.5 text-micro text-ink-3 underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          onClick={() => void retry()}
        >
          {t('feedback.retry')}
        </button>
      )}

      <form className="flex flex-col gap-1.5" onSubmit={(event) => void ask(event)}>
        <textarea
          name="issue-follow-up"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('feedback.discussionPlaceholder')}
          aria-label={t('feedback.discussionPlaceholder')}
          rows={2}
          autoComplete="off"
          disabled={running}
          className="w-full resize-y rounded-token border border-line bg-panel px-2.5 py-2 text-caption leading-[1.7] text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-60"
        />
        <div className="flex items-center gap-2">
          {sendFailed && (
            <p role="alert" className="min-w-0 flex-1 text-micro leading-[1.5] text-feedback">
              {t('feedback.discussionSendFailed')}
            </p>
          )}
          <button
            type="submit"
            disabled={running || draft.trim().length === 0}
            className="ms-auto rounded-token border border-line-strong bg-card px-2.5 py-1 text-micro text-ink-2 transition-colors hover:text-ink disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          >
            {t('feedback.send')}
          </button>
        </div>
      </form>
    </section>
  )
}
