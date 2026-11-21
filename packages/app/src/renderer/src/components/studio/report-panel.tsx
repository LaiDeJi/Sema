import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  estimatedLevelLabel,
  proseAttributes,
  type DocumentVersion,
  type LanguageId
} from '@sema/shared'
import { copyLanguageFor } from '../../lib/languages'
import { orderIssues } from '../../lib/review'

export type ActivationSource = 'card' | 'queue'

export interface ReportPanelProps {
  version: DocumentVersion
  /** The reviewed text's first language, for the L1 summary/explanation. */
  l1: LanguageId
  activeIssueId: string | null
  /** Increments when a mark asks its card to take focus and scroll. */
  focusCardToken: number
  onActivate: (issueId: string, source: ActivationSource) => void
  onAnnounce: (message: string) => void
}

/**
 * The settled report, rendered once and complete
 * (docs/design/feedback-studio.md:54-126). Cards are in document order; exactly
 * the active one expands. Copy is the only action — there is no Accept and no
 * bulk apply. The `见过 N 次` chip is #21's; this component leaves the meta row
 * ready for it.
 */
export function ReportPanel({
  version,
  l1,
  activeIssueId,
  focusCardToken,
  onActivate,
  onAnnounce
}: ReportPanelProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const copyLanguage = copyLanguageFor(i18n.language)
  const labelLanguage = copyLanguage === 'zh-CN' ? 'zh' : 'en'
  const ordered = orderIssues(version.issues)
  const activeIndex = Math.max(
    0,
    ordered.findIndex((issue) => issue.id === activeIssueId)
  )
  const cardRefs = useRef(new Map<string, HTMLButtonElement>())
  const summaryTriggerRef = useRef<HTMLButtonElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copyTimer = useRef<number | null>(null)
  const lastFocusToken = useRef(focusCardToken)

  useEffect(() => {
    if (focusCardToken === lastFocusToken.current) return
    lastFocusToken.current = focusCardToken
    if (!activeIssueId) return
    const card = cardRefs.current.get(activeIssueId)
    card?.focus()
    card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeIssueId, focusCardToken])

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!summaryOpen) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setSummaryOpen(false)
        summaryTriggerRef.current?.focus()
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (summaryRef.current?.contains(event.target as Node)) return
      if (summaryTriggerRef.current?.contains(event.target as Node)) return
      setSummaryOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [summaryOpen])

  function move(delta: number): void {
    const next = ordered[activeIndex + delta]
    if (!next) return
    onActivate(next.id, 'queue')
    cardRefs.current.get(next.id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  async function copy(issueId: string, fix: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(fix)
      setCopiedId(issueId)
      onAnnounce(t('feedback.copied'))
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => setCopiedId(null), 1600)
    } catch {
      // Clipboard permission refused: leave the label as Copy, never fail the report.
    }
  }

  const estimate = estimatedLevelLabel(version.estimatedLevel, labelLanguage)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto px-4">
        {version.issues.length === 0 ? (
          <div className="mt-4 rounded-token border border-dashed border-line-strong px-5 py-8 text-center">
            <h3 className="mb-1.5 text-[15px] font-medium text-ink-2">{t('feedback.noIssues')}</h3>
          </div>
        ) : (
          <ol className="flex flex-col gap-2 py-3">
            {ordered.map((issue, index) => {
              const active = issue.id === activeIssueId
              const explanationId = `issue-explanation-${version.id}-${issue.id}`
              return (
                <li
                  key={issue.id}
                  className={
                    active
                      ? 'rounded-token border border-line-strong bg-card'
                      : 'rounded-token border border-line bg-card/60'
                  }
                >
                  <div className="flex items-start gap-2 px-3 py-2.5">
                    <button
                      ref={(element) => {
                        if (element) cardRefs.current.set(issue.id, element)
                        else cardRefs.current.delete(issue.id)
                      }}
                      type="button"
                      aria-expanded={active}
                      aria-controls={explanationId}
                      className="flex min-w-0 flex-1 items-baseline gap-2 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      onClick={() => onActivate(issue.id, 'card')}
                    >
                      <span className="shrink-0 text-[10.5px] tabular-nums text-ink-3">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-[10.5px] tracking-[0.02em] text-ink-3">
                          {issue.category}
                        </span>
                        <span className="min-w-0 text-[12.5px] leading-[1.7] break-words">
                          <span className="text-ink-3 line-through decoration-feedback-line">
                            {issue.quote}
                          </span>
                          <span aria-hidden="true" className="px-1.5 text-ink-3">
                            →
                          </span>
                          <span className="prose-fix">{issue.suggestedFix}</span>
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="shrink-0 rounded px-1 py-0.5 text-[10.5px] text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                      onClick={() => void copy(issue.id, issue.suggestedFix)}
                    >
                      {copiedId === issue.id ? t('feedback.copied') : t('feedback.copy')}
                    </button>
                  </div>

                  {active && (
                    <div
                      id={explanationId}
                      className="border-t border-dashed border-line-strong px-3 py-2.5"
                    >
                      <p
                        {...proseAttributes(l1)}
                        className="prose-script text-[12px] leading-[1.8] text-ink-2"
                      >
                        {issue.explanationL1}
                      </p>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </div>

      <div className="shrink-0 border-t border-line px-4 py-2.5">
        <div className="flex items-center gap-2">
          <button
            ref={summaryTriggerRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={summaryOpen}
            className="rounded px-1 py-0.5 text-[11px] text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={() => setSummaryOpen((open) => !open)}
          >
            {t('feedback.summary')}
          </button>

          {ordered.length > 0 && (
            <div className="ms-auto flex items-center gap-1">
              <button
                type="button"
                aria-label={t('feedback.previous')}
                disabled={activeIndex <= 0}
                className="grid h-6 w-6 place-items-center rounded text-[13px] text-ink-2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-35"
                onClick={() => move(-1)}
              >
                ‹
              </button>
              <span className="text-[10.5px] tabular-nums text-ink-3">
                {activeIndex + 1} / {ordered.length}
              </span>
              <button
                type="button"
                aria-label={t('feedback.next')}
                disabled={activeIndex >= ordered.length - 1}
                className="grid h-6 w-6 place-items-center rounded text-[13px] text-ink-2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-35"
                onClick={() => move(1)}
              >
                ›
              </button>
            </div>
          )}
        </div>

        <p className="mt-1.5 text-[10.5px] text-ink-3">
          {t('feedback.filedCount', { count: version.issues.length })}
        </p>

        {summaryOpen && (
          <div
            ref={summaryRef}
            role="dialog"
            aria-label={t('feedback.summary')}
            className="mt-2 rounded-token border border-line-strong bg-card px-3 py-2.5 shadow-[0_12px_28px_rgba(10,15,10,0.14)]"
          >
            <p
              {...proseAttributes(l1)}
              className="prose-script text-[12px] leading-[1.8] text-ink-2"
            >
              {version.summaryL1}
            </p>
            <p className="mt-1.5 text-[10.5px] tabular-nums text-ink-3">
              {t('feedback.estimate', { level: estimate })}
            </p>
            <button
              type="button"
              className="mt-1 rounded px-1 py-0.5 text-[10.5px] text-ink-3 underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              onClick={() => {
                setSummaryOpen(false)
                summaryTriggerRef.current?.focus()
              }}
            >
              {t('feedback.close')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
