import type { Document } from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { DocumentGate } from '../../lib/documents'
import { Button } from '../ui/button'

export interface TopBarProps {
  document: Document | null
  /** Null while no document is open; the gate drives `获取反馈` only. */
  gate: DocumentGate | null
  onNewDocument: () => void
  /** #20 supplies the run starter; #19 only enables the action at the target. */
  onGetFeedback?: () => void
  /** Review mode adds `回到写作`; #21 supplies the review state. */
  reviewing?: boolean
  onBackToWriting?: () => void
}

/**
 * The studio's own 54px document bar: document identity and studio actions.
 * Level and the connection stay in the rail's foot card.
 */
export function TopBar({
  document,
  gate,
  onNewDocument,
  onGetFeedback,
  reviewing = false,
  onBackToWriting
}: TopBarProps): JSX.Element {
  const { t } = useTranslation()
  const kindLabel = document
    ? document.meta.kind === 'practice'
      ? t('doc.practice')
      : t('doc.free')
    : null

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
          </>
        ) : (
          <span className="text-[13px] text-ink-2">{t('shell.navWriting')}</span>
        )}
      </div>

      <div className="ms-auto flex shrink-0 items-center gap-[10px]">
        {reviewing && (
          <Button variant="outline" size="sm" onClick={onBackToWriting}>
            {t('actions.backToWriting')}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onNewDocument}>
          {t('documents.new')}
        </Button>
        <Button disabled={gate === null || !gate.met} onClick={onGetFeedback}>
          {t('actions.getFeedback')}
        </Button>
      </div>
    </header>
  )
}
