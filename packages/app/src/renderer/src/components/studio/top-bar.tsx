import type { Document, LanguageId, RunStatus } from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { DocumentGate } from '../../lib/documents'
import { Button } from '../ui/button'
import { VersionMenu } from './version-menu'

export interface TopBarProps {
  document: Document | null
  /** Null while no document is open; the gate drives `获取反馈` only. */
  gate: DocumentGate | null
  onNewDocument: () => void
  /** The run is streaming: the only exit is 取消 and the text is read-only. */
  running: boolean
  /** The marked snapshot is open in the left pane; `回到写作` swaps it out. */
  reviewing: boolean
  /** A saved report is available in the inspector without a model call. */
  reportAvailable: boolean
  /** The version being read; the menu lists every snapshot, newest first. */
  currentVersionId: string | null
  targetLanguage: LanguageId
  onSelectVersion: (versionId: string) => void
  phase: RunStatus
  /** Any settled version exists, so the action reads 重新批改. */
  hasReport: boolean
  onStart: () => void
  onCancel: () => void
  onBackToWriting: () => void
  /** Reopens the saved snapshot without starting another paid run. */
  onViewFeedback: () => void
}

/**
 * The studio's own 54px document bar: document identity and studio actions.
 * Level and the connection stay in the rail's foot card.
 */
export function TopBar({
  document,
  gate,
  onNewDocument,
  running,
  reviewing,
  reportAvailable,
  currentVersionId,
  targetLanguage,
  onSelectVersion,
  phase,
  hasReport,
  onStart,
  onCancel,
  onBackToWriting,
  onViewFeedback
}: TopBarProps): JSX.Element {
  const { t } = useTranslation()
  const kindLabel = document
    ? document.meta.kind === 'practice'
      ? t('doc.practice')
      : t('doc.free')
    : null
  const settledBefore = phase === 'settled' || phase === 'settled-empty' || hasReport
  const primaryLabel = running
    ? t('feedback.cancel')
    : settledBefore
      ? t('feedback.reviewAgain')
      : t('actions.getFeedback')

  return (
    <header className="flex h-[54px] shrink-0 items-center gap-3 border-b border-line bg-bar px-[18px] max-[760px]:gap-2 max-[760px]:px-3">
      <div className="flex min-w-0 items-baseline gap-[9px]">
        {document && kindLabel ? (
          <>
            <span className="shrink-0 text-[13px] text-ink-2">{kindLabel}</span>
            <span className="shrink-0 text-ink-3 opacity-55" aria-hidden="true">
              /
            </span>
            <span className="truncate text-[13px] text-ink-2 max-[760px]:hidden">
              {document.meta.title}
            </span>
            <span className="shrink-0 rounded-full border border-line-strong px-2 py-[2px] text-[10.5px] text-ink-3 max-[760px]:hidden">
              {kindLabel}
            </span>
            {running && (
              <span className="shrink-0 rounded-full border border-line-strong px-2 py-[2px] text-[10.5px] text-ink-3">
                {t('feedback.readOnlyPill')}
              </span>
            )}
          </>
        ) : (
          <span className="text-[13px] text-ink-2">{t('shell.navWriting')}</span>
        )}
      </div>

      {document && reportAvailable && currentVersionId && (
        <VersionMenu
          versions={document.versions}
          currentVersionId={currentVersionId}
          targetLanguage={targetLanguage}
          unit={document.meta.unit}
          onSelect={onSelectVersion}
        />
      )}

      <div className="ms-auto flex shrink-0 items-center gap-[10px]">
        {reviewing ? (
          <Button variant="outline" size="sm" onClick={onBackToWriting}>
            {t('actions.backToWriting')}
          </Button>
        ) : (
          reportAvailable && (
            <Button variant="outline" size="sm" onClick={onViewFeedback}>
              {t('feedback.viewFeedback')}
            </Button>
          )
        )}
        <Button variant="outline" size="sm" disabled={running} onClick={onNewDocument}>
          {t('documents.new')}
        </Button>
        <Button
          disabled={!running && (gate === null || !gate.met)}
          onClick={running ? onCancel : onStart}
        >
          {primaryLabel}
        </Button>
      </div>
    </header>
  )
}
