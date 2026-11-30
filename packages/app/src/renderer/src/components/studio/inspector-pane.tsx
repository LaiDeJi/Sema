import type { Document, DocumentVersion, LanguageId, RunFailureKind, RunState } from '@sema/shared'
import { failureActions, failureCopy, proseAttributes, reviewKindOf } from '@sema/shared'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { documentGate, unitLabel } from '../../lib/documents'
import { liveFiledIssueCount } from '../../lib/review'
import { Button } from '../ui/button'
import { ReportPanel, type ActivationSource } from './report-panel'

export interface InspectorPaneProps {
  document: Document | null
  wordCount: number
  run: RunState | null
  /** The version under review, when the run settled or was restored. */
  version: DocumentVersion | null
  /** A stored version exists but its report is placeholder/meta prose. */
  reviewUnavailable?: boolean
  /** The owning profile/document, for saved follow-up Q&A. */
  profileId: string
  documentId: string | null
  /** First language for the report's summary and explanations. */
  l1: LanguageId
  /** The profile's target language for quotes, fixes, and their stack. */
  targetLanguage: LanguageId
  activeIssueId: string | null
  categoryFilter: string | null
  onCategoryFilter: (category: string | null) => void
  seenCounts: Readonly<Record<string, number>> | null
  showAllMarks: boolean
  onToggleMarks: () => void
  focusCardToken: number
  scrollCardToken: number
  onActivate: (issueId: string, source: ActivationSource) => void
  onStart: () => void
  onCheckConnection: (kind?: RunFailureKind) => void
  /** Re-reads the document after a follow-up question or answer is saved. */
  onRefreshDocument: () => void
}

/**
 * The report pane. While a run streams it is status only — the count slot, a
 * 2px hairline, and the slow line — never partial cards or marks. A settle
 * renders the report once; failures are a red headline + one sentence + the
 * actions, with the raw provider text kept in main's log.
 */
export function InspectorPane({
  document,
  wordCount,
  run,
  version,
  reviewUnavailable = false,
  profileId,
  documentId,
  l1,
  targetLanguage,
  activeIssueId,
  categoryFilter,
  onCategoryFilter,
  seenCounts,
  showAllMarks,
  onToggleMarks,
  focusCardToken,
  scrollCardToken,
  onActivate,
  onStart,
  onCheckConnection,
  onRefreshDocument
}: InspectorPaneProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const [copied, setCopied] = useState<{
    text: string
    runId: string | null
    nonce: number
  } | null>(null)
  const gate = document ? documentGate(document.meta.targetWords, wordCount) : null
  const unit = document
    ? unitLabel(t, targetLanguage, document.meta.unit, document.meta.targetWords)
    : ''
  const blocked = document !== null && gate !== null && !gate.met
  const running = run?.status === 'running'
  const failure = run?.status === 'failed' ? run.failure : null
  const cancelled = run?.status === 'cancelled'
  const filedIssueCount = liveFiledIssueCount(run, version)
  const priorVersion = version?.revisionOf
    ? document?.versions.find((entry) => entry.id === version.revisionOf)
    : undefined
  const priorIssueIds = new Set(priorVersion?.issues.map((issue) => issue.id) ?? [])
  const remainingIssueIds = new Set(
    version?.issues.filter((issue) => priorIssueIds.has(issue.id)).map((issue) => issue.id) ?? []
  )
  const resolvedCount = version?.resolvedIssues?.length ?? 0

  // One polite announcement per settle/failure/cancel; nothing during streaming.
  // It is derived, so returning to the surface does not queue a second message.
  const derivedAnnouncement =
    run?.status === 'settled' || run?.status === 'settled-empty'
      ? (run.issueCount ?? 0) === 0
        ? reviewKindOf(version ?? {}) === 'revision' && (version?.resolvedIssues?.length ?? 0) > 0
          ? t('feedback.completionRevisionClear')
          : t('feedback.announceEmpty')
        : t('feedback.announceSettled', { count: run.issueCount ?? 0 })
      : run?.status === 'failed' && failure
        ? t('feedback.announceFailed', {
            headline: failureCopy(failure, i18n.language).headline
          })
        : run?.status === 'cancelled'
          ? t('feedback.announceCancelled')
          : ''
  const announcement =
    copied && copied.runId === (run?.runId ?? null) ? copied.text : derivedAnnouncement

  const slot = running
    ? t('feedback.reviewingCount', { count: run?.issuesReceived ?? 0 })
    : cancelled
      ? t('feedback.cancelled')
      : failure
        ? t('feedback.failed')
        : reviewUnavailable
          ? t('feedback.unavailableSlot')
          : version
            ? t('feedback.openIssues', { count: version.issues.length })
            : t('feedback.statusWaiting')

  return (
    <aside
      aria-label={failure ? failureCopy(failure, i18n.language).headline : t('inspector.label')}
      className="flex w-[356px] shrink-0 flex-col border-s border-line bg-panel max-[620px]:max-h-[50%] max-[620px]:w-full max-[620px]:border-s-0 max-[620px]:border-t"
    >
      <div className="border-b border-line px-4 pb-3 pt-[18px] max-[760px]:px-3 max-[760px]:pb-2.5 max-[760px]:pt-3.5">
        <div className="flex items-center gap-2">
          <h2 className="text-[17px] font-medium">{t('feedback.correctnessTitle')}</h2>
          <span className="ms-auto text-micro text-ink-3 tabular-nums" aria-live="off">
            {slot}
          </span>
        </div>
        <p className="mt-1.5 text-[11px] leading-[1.65] text-ink-3">
          {t('feedback.correctnessScope')}
        </p>
        {version && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-line px-1.5 py-px text-[9.5px] text-ink-3">
              {reviewKindOf(version) === 'revision'
                ? t('feedback.revisionCheck')
                : t('feedback.fullCheck')}
            </span>
            {run?.reused && (
              <span className="rounded-full border border-line px-1.5 py-px text-[9.5px] text-ink-3">
                {t('feedback.reusedReport')}
              </span>
            )}
          </div>
        )}
      </div>

      {running && <div className="run-hairline" aria-hidden="true" />}

      <p className="sr-only" role="status" aria-live="polite">
        <span
          key={
            copied && copied.runId === (run?.runId ?? null)
              ? copied.nonce
              : `${run?.runId ?? 'idle'}:${run?.status ?? 'idle'}`
          }
        >
          {announcement}
        </span>
      </p>

      {running ? (
        <div className="flex-1 overflow-y-auto p-4">
          {run.slow && (
            <p className="text-caption leading-[1.8] text-ink-3">{t('feedback.slow')}</p>
          )}
        </div>
      ) : failure ? (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="border-s-2 border-feedback py-0.5 ps-3">
            <h3 className="text-control font-medium text-feedback">
              {failureCopy(failure, i18n.language).headline}
            </h3>
            <p className="mt-1 text-caption leading-[1.8] text-ink-2">
              {failureCopy(failure, i18n.language).sentence}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {failureActions(failure.kind).map((action, index) =>
                action === 'retry' ? (
                  <Button
                    key={action}
                    variant={index === 0 ? 'default' : 'outline'}
                    size="sm"
                    onClick={onStart}
                  >
                    {t('feedback.retry')}
                  </Button>
                ) : (
                  <Button
                    key={action}
                    variant={index === 0 ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => onCheckConnection(failure.kind)}
                  >
                    {t('feedback.checkConnection')}
                  </Button>
                )
              )}
            </div>
          </div>
        </div>
      ) : reviewUnavailable ? (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="border-s-2 border-line-strong py-0.5 ps-3" role="status">
            <h3 className="text-control font-medium text-ink">{t('feedback.unavailableTitle')}</h3>
            <p className="mt-1 text-caption leading-[1.8] text-ink-2">
              {t('feedback.unavailableBody')}
            </p>
            <Button size="sm" className="mt-2.5" data-primary-action="" onClick={onStart}>
              {t('feedback.checkAgain')}
            </Button>
          </div>
        </div>
      ) : version ? (
        <>
          <div className="shrink-0 border-b border-line px-4 py-3 max-[760px]:px-3">
            <p className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-[24px] font-medium leading-none text-ink">
                {version.issues.length}
              </span>
              <span className="text-caption text-ink-2">{t('feedback.openIssuesShort')}</span>
            </p>
            <p className="mt-1.5 text-[11px] leading-[1.65] text-ink-3">
              {version.issues.length === 0
                ? reviewKindOf(version) === 'revision' && resolvedCount > 0
                  ? t('feedback.completionRevisionClear')
                  : t('feedback.completionClear')
                : t('feedback.completionOpen')}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Button data-primary-action="" disabled={blocked} onClick={onStart}>
                {t('feedback.checkAgain')}
              </Button>
            </div>
            {blocked && document && gate && (
              <p className="mt-1.5 text-[11px] leading-[1.65] text-ink-3 tabular-nums">
                {t('inspector.blocked', {
                  target: gate.minimum,
                  unit,
                  remaining: gate.remaining
                })}
              </p>
            )}
            {reviewKindOf(version) === 'revision' && (
              <p className="mt-1 text-[10.5px] leading-[1.6] text-ink-3 tabular-nums">
                {t('feedback.revisionBreakdown', {
                  resolved: resolvedCount,
                  remaining: remainingIssueIds.size,
                  new: version.issues.length - remainingIssueIds.size
                })}
              </p>
            )}
            {version.resolvedIssues && version.resolvedIssues.length > 0 && (
              <details className="mt-2.5">
                <summary className="cursor-pointer rounded text-micro tabular-nums text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent">
                  {t('feedback.resolvedCount', { count: version.resolvedIssues.length })}
                </summary>
                <ul className="mt-1.5 flex flex-col gap-1.5">
                  {version.resolvedIssues.map((issue) => (
                    <li key={issue.id} className="flex items-baseline gap-2">
                      <span className="shrink-0 text-[10px] tabular-nums text-ink-3">
                        {t('feedback.resolved')}
                      </span>
                      <span
                        {...proseAttributes(targetLanguage)}
                        className="prose-script min-w-0 text-[11.5px] text-ink-3 line-through decoration-line-strong"
                      >
                        {issue.quote}
                      </span>
                      <span
                        {...proseAttributes(l1)}
                        className="prose-script shrink-0 text-[10px] text-ink-3"
                      >
                        {issue.category}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          <ReportPanel
            version={version}
            profileId={profileId}
            documentId={documentId}
            l1={l1}
            targetLanguage={targetLanguage}
            filedIssueCount={filedIssueCount}
            activeIssueId={activeIssueId}
            categoryFilter={categoryFilter}
            onCategoryFilter={onCategoryFilter}
            seenCounts={seenCounts}
            showAllMarks={showAllMarks}
            onToggleMarks={onToggleMarks}
            focusCardToken={focusCardToken}
            scrollCardToken={scrollCardToken}
            onActivate={onActivate}
            onAnnounce={(text) => setCopied({ text, runId: run?.runId ?? null, nonce: Date.now() })}
            onRefreshDocument={onRefreshDocument}
            onCheckConnection={onCheckConnection}
            remainingIssueIds={remainingIssueIds}
          />
        </>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          {blocked && document && gate ? (
            <div className="rounded-token border border-dashed border-line-strong px-5 py-8 text-center">
              <p className="text-[12.5px] leading-[1.8] text-ink-2 tabular-nums">
                {t('inspector.blocked', {
                  target: gate.minimum,
                  unit,
                  remaining: gate.remaining
                })}
              </p>
            </div>
          ) : (
            <div className="rounded-token border border-dashed border-line-strong px-5 py-8 text-center">
              <h3 className="mb-1.5 text-[15px] font-medium text-ink-2">
                {cancelled ? t('feedback.cancelled') : t('inspector.emptyTitle')}
              </h3>
              {!cancelled && (
                <p className="text-label leading-[1.7] text-ink-3">{t('inspector.emptyBody')}</p>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  )
}
