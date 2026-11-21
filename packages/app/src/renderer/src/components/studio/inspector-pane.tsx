import type { Document } from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { documentGate } from '../../lib/documents'

export interface InspectorPaneProps {
  document: Document | null
  wordCount: number
}

/**
 * The report pane in write mode. Below the target it is blocked, not failed:
 * one quiet sentence, no request, no red. #20 replaces the idle block with run
 * states once `获取反馈` is wired.
 */
export function InspectorPane({ document, wordCount }: InspectorPaneProps): JSX.Element {
  const { t } = useTranslation()
  const gate = document ? documentGate(document.meta.targetWords, wordCount) : null
  const unit = document
    ? t(`doc.unit.${document.meta.unit}`, { count: document.meta.targetWords })
    : ''
  const blocked = document !== null && gate !== null && !gate.met

  return (
    <aside
      aria-label={t('inspector.label')}
      className="flex w-[356px] shrink-0 flex-col border-s border-line bg-panel max-[1100px]:max-h-[46%] max-[1100px]:w-full max-[1100px]:border-s-0 max-[1100px]:border-t"
    >
      <div className="border-b border-line px-4 pb-3 pt-[18px] max-[760px]:px-3 max-[760px]:pb-2.5 max-[760px]:pt-3.5">
        <div className="flex items-center gap-2">
          <h2 className="text-[17px] font-medium">{t('inspector.title')}</h2>
          <span className="ms-auto text-[10.5px] text-ink-3 tabular-nums">
            {t('inspector.waiting')}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {blocked && document && gate ? (
          <div className="rounded-token border border-dashed border-line-strong px-5 py-8 text-center">
            <p className="text-[12.5px] leading-[1.8] text-ink-2 tabular-nums">
              {t('inspector.blocked', {
                target: gate.target,
                unit,
                remaining: gate.remaining
              })}
            </p>
          </div>
        ) : (
          <div className="rounded-token border border-dashed border-line-strong px-5 py-8 text-center">
            <h3 className="mb-1.5 text-[15px] font-medium text-ink-2">
              {t('inspector.emptyTitle')}
            </h3>
            <p className="text-[11.5px] leading-[1.7] text-ink-3">{t('inspector.emptyBody')}</p>
          </div>
        )}
      </div>
    </aside>
  )
}
