import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  estimatedLevelLabel,
  proseAttributes,
  type DocumentVersion,
  type LanguageId,
  type RunFailureKind
} from '@sema/shared'
import { copyLanguageFor } from '../../lib/languages'
import { preferredScrollBehavior } from '../../lib/motion'
import { categoryCounts, filteredIssues, orderIssues, seenCountForIssue } from '../../lib/review'
import { scrollIntoCenterWithin } from '../../lib/scroll-center'
import { IssueDiscussion } from './issue-discussion'

export type ActivationSource = 'card' | 'queue'

export interface ReportPanelProps {
  version: DocumentVersion
  /** The owning profile/document, for the saved follow-up threads. */
  profileId?: string
  documentId?: string | null
  /** The reviewed text's first language, for the L1 summary/explanation. */
  l1: LanguageId
  /** The profile's target language, for quotes, fixes, and their stack. */
  targetLanguage: LanguageId
  /**
   * The live settle's filed issue count. Null on a historical report: an old
   * version has no run to claim, so the filing line is absent.
   */
  filedIssueCount: number | null
  activeIssueId: string | null
  /** `全部` when null; a chip only narrows the card list, never the queue. */
  categoryFilter: string | null
  onCategoryFilter: (category: string | null) => void
  /** Issue id → `见过 N 次` count from main; null until the read settles. */
  seenCounts: Readonly<Record<string, number>> | null
  /** Inspector foot's 显示全部标记: on shows the hairline layer, off keeps one mark. */
  showAllMarks: boolean
  onToggleMarks: () => void
  /** Increments when a mark asks its card to take focus and scroll. */
  focusCardToken: number
  /** Increments when the queue or j/k asks the active card to scroll into view. */
  scrollCardToken: number
  onActivate: (issueId: string, source: ActivationSource) => void
  onAnnounce: (message: string) => void
  /** Re-reads the document after a follow-up question or answer is saved. */
  onRefreshDocument?: () => void
  onCheckConnection?: (kind?: RunFailureKind) => void
  /** Revision checks only: current issues that survived from the prior report. */
  remainingIssueIds?: ReadonlySet<string>
}

/**
 * The settled report, rendered once and complete
 * (docs/design/feedback-studio.md). Cards are in document order and every card
 * shows its own explanation inline; selecting a card only changes which issue
 * is active, never which explanations are visible. Category chips are the run's
 * exact strings with counts and only narrow this list. Copy and Ask are the
 * card actions — there is no Accept and no bulk apply; Ask reveals the saved
 * thread and composer only when opened. The `见过 N 次` chip is read from main
 * and only rendered here.
 */
export function ReportPanel({
  version,
  profileId,
  documentId,
  l1,
  targetLanguage,
  filedIssueCount,
  activeIssueId,
  categoryFilter,
  onCategoryFilter,
  seenCounts,
  showAllMarks,
  onToggleMarks,
  focusCardToken,
  scrollCardToken,
  onActivate,
  onAnnounce,
  onRefreshDocument,
  onCheckConnection,
  remainingIssueIds
}: ReportPanelProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const copyLanguage = copyLanguageFor(i18n.language)
  const labelLanguage = copyLanguage === 'zh-CN' ? 'zh' : 'en'
  const ordered = orderIssues(version.issues)
  const visible = filteredIssues(version.issues, categoryFilter)
  const chips = categoryCounts(version.issues)
  const positions = new Map(ordered.map((issue, index) => [issue.id, index + 1]))
  const activeIndex = Math.max(
    0,
    ordered.findIndex((issue) => issue.id === activeIssueId)
  )
  const canDiscuss =
    profileId !== undefined &&
    documentId !== null &&
    documentId !== undefined &&
    onRefreshDocument !== undefined
  const cardRefs = useRef(new Map<string, HTMLButtonElement>())
  const cardListRef = useRef<HTMLDivElement>(null)
  const summaryTriggerRef = useRef<HTMLButtonElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [openDiscussionId, setOpenDiscussionId] = useState<string | null>(null)
  const copyTimer = useRef<number | null>(null)
  const lastFocusToken = useRef(focusCardToken)
  const lastScrollCardToken = useRef(scrollCardToken)

  useEffect(() => {
    if (focusCardToken === lastFocusToken.current) return
    lastFocusToken.current = focusCardToken
    if (!activeIssueId) return
    const card = cardRefs.current.get(activeIssueId)
    card?.focus({ preventScroll: true })
    if (card && cardListRef.current) {
      scrollIntoCenterWithin(cardListRef.current, card, preferredScrollBehavior())
    }
  }, [activeIssueId, focusCardToken])

  useEffect(() => {
    if (scrollCardToken === lastScrollCardToken.current) return
    lastScrollCardToken.current = scrollCardToken
    if (!activeIssueId || !cardListRef.current) return
    const card = cardRefs.current.get(activeIssueId)
    if (card) scrollIntoCenterWithin(cardListRef.current, card, preferredScrollBehavior())
  }, [activeIssueId, scrollCardToken])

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
        closeSummary()
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (summaryRef.current?.contains(event.target as Node)) return
      if (summaryTriggerRef.current?.contains(event.target as Node)) return
      closeSummary()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [summaryOpen])

  useEffect(() => {
    if (!summaryOpen) return
    summaryRef.current?.focus()
  }, [summaryOpen])

  function closeSummary(): void {
    setSummaryOpen(false)
    summaryTriggerRef.current?.focus()
  }

  function move(delta: number): void {
    const next = ordered[activeIndex + delta]
    if (!next) return
    onActivate(next.id, 'queue')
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

  const estimate = version.estimatedLevel
    ? estimatedLevelLabel(version.estimatedLevel, labelLanguage)
    : null
  const target = proseAttributes(targetLanguage)
  const l1Attrs = proseAttributes(l1)
  const chipBase =
    'flex items-baseline gap-1 rounded-full border px-2 py-0.5 text-micro transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'
  const chipOn = 'border-line-strong bg-card text-ink'
  const chipOff = 'border-line text-ink-3 hover:border-line-strong hover:text-ink-2'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {chips.length > 0 && (
        <div
          className="flex flex-wrap gap-1.5 border-b border-line px-4 py-2.5"
          role="group"
          aria-label={t('feedback.categoriesLabel')}
        >
          <button
            type="button"
            aria-pressed={categoryFilter === null}
            className={`${chipBase} ${categoryFilter === null ? chipOn : chipOff}`}
            onClick={() => onCategoryFilter(null)}
          >
            {t('feedback.allCategories')}
          </button>
          {chips.map((chip) => (
            <button
              key={chip.category}
              type="button"
              aria-pressed={categoryFilter === chip.category}
              aria-label={t('feedback.categoryChip', {
                category: chip.category,
                count: chip.count
              })}
              className={`${chipBase} ${categoryFilter === chip.category ? chipOn : chipOff}`}
              onClick={() => onCategoryFilter(chip.category)}
            >
              <span {...l1Attrs} className="prose-script">
                {chip.category}
              </span>
              <span className="tabular-nums opacity-70">{chip.count}</span>
            </button>
          ))}
        </div>
      )}

      <div ref={cardListRef} className="flex-1 overflow-y-auto px-4">
        {version.issues.length === 0 ? (
          <div className="mt-4 rounded-token border border-dashed border-line-strong px-5 py-8 text-center">
            <h3 className="mb-1.5 text-[15px] font-medium text-ink-2">{t('feedback.noIssues')}</h3>
          </div>
        ) : (
          <ol className="flex flex-col gap-2 py-3">
            {visible.map((issue) => {
              const active = issue.id === activeIssueId
              const seen = seenCountForIssue(seenCounts, issue.id)
              return (
                <li
                  key={issue.id}
                  className={
                    active
                      ? 'rounded-token border border-accent bg-card/60'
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
                      data-issue-id={issue.id}
                      data-active={active}
                      aria-pressed={active}
                      className={`flex min-w-0 flex-1 items-baseline gap-2 rounded-token text-start transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                        active ? 'text-ink' : ''
                      }`}
                      onClick={() => onActivate(issue.id, 'card')}
                    >
                      <span className="shrink-0 text-micro tabular-nums text-ink-3">
                        {String(positions.get(issue.id) ?? 0).padStart(2, '0')}
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                          <span
                            {...l1Attrs}
                            className="prose-script text-micro tracking-[0.02em] text-ink-3"
                          >
                            {issue.category}
                          </span>
                          {seen !== null && (
                            <span className="rounded-full border border-line px-1.5 py-px text-[9.5px] tabular-nums text-ink-3">
                              {t('feedback.seenCount', { count: seen })}
                            </span>
                          )}
                          {remainingIssueIds?.has(issue.id) && (
                            <span className="rounded-full border border-line px-1.5 py-px text-[9.5px] text-ink-3">
                              {t('feedback.remainingChip')}
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 text-[12.5px] leading-[1.7] break-words">
                          <span
                            {...target}
                            className="prose-script text-ink-3 line-through decoration-feedback-line"
                          >
                            {issue.quote}
                          </span>
                          <span aria-hidden="true" className="px-1.5 text-ink-3">
                            →
                          </span>
                          <span {...target} className="prose-script prose-fix">
                            {issue.suggestedFix}
                          </span>
                        </span>
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        className="rounded px-1 py-0.5 text-micro text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                        onClick={() => void copy(issue.id, issue.suggestedFix)}
                      >
                        {copiedId === issue.id ? t('feedback.copied') : t('feedback.copy')}
                      </button>
                      {canDiscuss && (
                        <button
                          type="button"
                          aria-expanded={active && openDiscussionId === issue.id}
                          className="rounded px-1 py-0.5 text-micro text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                          onClick={() => {
                            if (!active) onActivate(issue.id, 'card')
                            setOpenDiscussionId(issue.id)
                          }}
                        >
                          {t('feedback.ask')}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-dashed border-line-strong px-3 py-2.5">
                    <p
                      {...proseAttributes(l1)}
                      className="prose-script text-caption leading-[1.8] text-ink-2"
                    >
                      {issue.explanationL1}
                    </p>
                    {openDiscussionId === issue.id &&
                      canDiscuss &&
                      profileId &&
                      documentId &&
                      onRefreshDocument && (
                        <IssueDiscussion
                          profileId={profileId}
                          documentId={documentId}
                          version={version}
                          issue={issue}
                          l1={l1}
                          onHide={() => setOpenDiscussionId(null)}
                          onRefreshDocument={onRefreshDocument}
                          onCheckConnection={(kind) => onCheckConnection?.(kind)}
                        />
                      )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </div>

      <div className="shrink-0 border-t border-line px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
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

          <button
            type="button"
            aria-pressed={showAllMarks}
            className={
              showAllMarks
                ? 'rounded-full border border-line-strong bg-card px-2 py-0.5 text-micro text-ink-2 transition-colors hover:border-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'
                : 'rounded-full border border-dashed border-line px-2 py-0.5 text-micro text-ink-3 transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'
            }
            onClick={onToggleMarks}
          >
            {t('feedback.allMarks')}
          </button>

          {ordered.length > 0 && (
            <div className="ms-auto flex items-center gap-1">
              <button
                type="button"
                aria-label={t('feedback.previous')}
                disabled={activeIndex <= 0}
                className="grid h-6 w-6 place-items-center rounded text-control text-ink-2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-35"
                onClick={() => move(-1)}
              >
                ‹
              </button>
              <span className="text-micro tabular-nums text-ink-3">
                {activeIndex + 1} / {ordered.length}
              </span>
              <button
                type="button"
                aria-label={t('feedback.next')}
                disabled={activeIndex >= ordered.length - 1}
                className="grid h-6 w-6 place-items-center rounded text-control text-ink-2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-35"
                onClick={() => move(1)}
              >
                ›
              </button>
            </div>
          )}
        </div>

        {filedIssueCount !== null && (
          <p className="mt-1.5 text-micro text-ink-3">
            {t('feedback.filedCount', { count: filedIssueCount })}
          </p>
        )}

        {summaryOpen && (
          <div
            ref={summaryRef}
            role="dialog"
            aria-label={t('feedback.summary')}
            tabIndex={-1}
            className="mt-2 rounded-token border border-line-strong bg-card px-3 py-2.5 shadow-[var(--shadow-panel)] focus:outline-none"
          >
            <p
              {...proseAttributes(l1)}
              className="prose-script text-caption leading-[1.8] text-ink-2"
            >
              {version.summaryL1 ?? ''}
            </p>
            {estimate && (
              <p className="mt-1.5 text-micro tabular-nums text-ink-3">
                {t('feedback.estimate', { level: estimate })}
              </p>
            )}
            <button
              type="button"
              className="mt-1 rounded px-1 py-0.5 text-micro text-ink-3 underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              onClick={closeSummary}
            >
              {t('feedback.close')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
