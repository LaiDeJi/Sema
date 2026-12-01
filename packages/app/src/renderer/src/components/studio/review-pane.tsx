import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  SCENARIOS,
  proseAttributes,
  type Document,
  type DocumentVersion,
  type Issue,
  type ProfileSettings
} from '@sema/shared'
import { unitLabel } from '../../lib/documents'
import { copyLanguageFor } from '../../lib/languages'
import { preferredScrollBehavior } from '../../lib/motion'
import { orderIssues, reviewParagraphs } from '../../lib/review'
import { scrollIntoCenterWithin } from '../../lib/scroll-center'

export interface ReviewPaneProps {
  document: Document
  version: DocumentVersion
  profile: ProfileSettings
  activeIssueId: string | null
  /** The inspector foot's 显示全部标记 toggle; off keeps only the active mark. */
  showAllMarks: boolean
  /** Increments when a card or the queue asks the mark to scroll into view. */
  scrollMarkToken: number
  onActivate: (issueId: string) => void
}

interface MarkTooltip {
  issue: Issue
  left: number
  top: number
  placement: 'above' | 'below'
  source: 'hover' | 'focus'
}

/**
 * The settled report's immutable text, read-only. Marks are focusable buttons
 * with index + category + quote in the accessible name; the active one is the
 * only saturated mark, every other is a dotted hairline. Each issue's first
 * visible fragment carries a zero-padded order number as a decorative raised
 * superscript (`01`…), matching the cards; it is hidden from the accessible
 * name and text selection. Hover and focus show category + quote only — never
 * `explanationL1`. No caret: review reads and copies, it never edits.
 */
export function ReviewPane({
  document,
  version,
  profile,
  activeIssueId,
  showAllMarks,
  scrollMarkToken,
  onActivate
}: ReviewPaneProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const attributes = proseAttributes(profile.targetLanguage)
  const copy = copyLanguageFor(i18n.language)
  const labelLanguage = copy === 'zh-CN' ? 'zh' : 'en'
  const scenario = document.meta.scenarioId
    ? SCENARIOS.find((entry) => entry.id === document.meta.scenarioId)
    : undefined
  const ordered = orderIssues(version.issues)
  const issueIndex = new Map(ordered.map((issue, index) => [issue.id, index]))
  const paragraphs = reviewParagraphs(version.text, ordered)
  const isVisibleIssue = (issueId: string | null): issueId is string =>
    issueId !== null && (showAllMarks || issueId === activeIssueId)
  // Only the first visible fragment of each issue carries its number, so a
  // quote spanning lines (or interrupted by an overlap) never repeats it.
  const numberedFragments = new Map<string, { start: number; index: number }>()
  for (const paragraph of paragraphs) {
    paragraph.segments.forEach((segment, index) => {
      const issueId = segment.issueId
      if (!isVisibleIssue(issueId) || numberedFragments.has(issueId)) return
      numberedFragments.set(issueId, { start: paragraph.start, index })
    })
  }
  const sectionRef = useRef<HTMLElement>(null)
  const lastScrollToken = useRef(scrollMarkToken)
  const [tooltip, setTooltip] = useState<MarkTooltip | null>(null)

  useEffect(() => {
    if (scrollMarkToken === lastScrollToken.current) return
    lastScrollToken.current = scrollMarkToken
    if (!activeIssueId) return
    const section = sectionRef.current
    if (!section) return
    const marks = section.querySelectorAll<HTMLElement>('[data-issue-id]')
    const mark = [...marks].find((element) => element.dataset.issueId === activeIssueId)
    if (mark) scrollIntoCenterWithin(section, mark, preferredScrollBehavior())
  }, [activeIssueId, scrollMarkToken])

  // The bubble is a visual hint for the element under the pointer or focus.
  // When the hairline layer is off, only the active mark can still show it.
  const visibleTooltip =
    tooltip && (showAllMarks || tooltip.issue.id === activeIssueId) ? tooltip : null

  useEffect(() => {
    if (!visibleTooltip) return
    const hide = (): void => setTooltip(null)
    window.addEventListener('resize', hide)
    return () => window.removeEventListener('resize', hide)
  }, [visibleTooltip])

  function showTooltip(issue: Issue, element: HTMLButtonElement, source: 'hover' | 'focus'): void {
    const rect = element.getBoundingClientRect()
    const half = Math.min(150, Math.max(0, (window.innerWidth - 16) / 2))
    const left = Math.min(
      Math.max(rect.left + rect.width / 2, half + 8),
      window.innerWidth - half - 8
    )
    const placement = rect.top > 56 ? 'above' : 'below'
    setTooltip({
      issue,
      left,
      top: placement === 'above' ? rect.top - 8 : rect.bottom + 8,
      placement,
      source
    })
  }

  // A hover bubble closes on scroll. A focus bubble keeps following its mark:
  // keyboard users may tab to a mark that the browser brings into view.
  function onScroll(): void {
    setTooltip((current) => {
      if (!current) return null
      if (current.source === 'hover') return null
      const focused = window.document.activeElement
      if (!(focused instanceof HTMLButtonElement) || focused.dataset.issueId !== current.issue.id) {
        return null
      }
      const rect = focused.getBoundingClientRect()
      const half = Math.min(150, Math.max(0, (window.innerWidth - 16) / 2))
      const left = Math.min(
        Math.max(rect.left + rect.width / 2, half + 8),
        window.innerWidth - half - 8
      )
      const placement = rect.top > 56 ? 'above' : 'below'
      return {
        ...current,
        left,
        top: placement === 'above' ? rect.top - 8 : rect.bottom + 8,
        placement
      }
    })
  }

  return (
    <section
      ref={sectionRef}
      aria-label={t('feedback.reportLabel')}
      className="quiet-scroll min-w-0 flex-1 overflow-y-auto overscroll-contain"
      onScroll={onScroll}
    >
      <div className="mx-auto w-full max-w-[680px] px-11 pb-[110px] pt-[52px] max-[760px]:px-[22px] max-[760px]:pt-8">
        <p className="mb-3.5 text-label tracking-[0.02em] text-ink-3">
          <span>
            {document.meta.kind === 'practice' ? t('doc.practice') : t('doc.free')}
            {scenario ? ` · ${scenario.label[labelLanguage]}` : ''}
          </span>
          <span aria-hidden="true"> · </span>
          <span className="tabular-nums">
            {t('editor.target', {
              target: document.meta.targetWords,
              unit: unitLabel(
                t,
                profile.targetLanguage,
                document.meta.unit,
                document.meta.targetWords
              )
            })}
          </span>
          <span aria-hidden="true"> · </span>
          <span className="tabular-nums">
            {t('editor.count', {
              amount: version.wordCount,
              unit: unitLabel(t, profile.targetLanguage, document.meta.unit, version.wordCount)
            })}
          </span>
        </p>

        <h1
          {...attributes}
          className="prose-script mb-[22px] text-[30px] font-medium tracking-[-0.005em] text-balance max-[760px]:text-[24px]"
        >
          {document.meta.title}
        </h1>

        <div {...attributes} className="prose-doc review-prose doc-editor">
          {paragraphs.map((paragraph) => (
            <p key={paragraph.start}>
              {paragraph.segments.length === 1 && paragraph.segments[0]?.text === '' && <br />}
              {paragraph.segments.map((segment, index) => {
                const issue =
                  segment.issueId === null
                    ? undefined
                    : ordered.find((entry) => entry.id === segment.issueId)
                if (!issue || !isVisibleIssue(issue.id)) {
                  return <span key={index}>{segment.text}</span>
                }
                const position = (issueIndex.get(issue.id) ?? 0) + 1
                const firstFragment = numberedFragments.get(issue.id)
                return (
                  <button
                    key={`${segment.issueId}-${index}`}
                    type="button"
                    className="review-mark"
                    data-issue-id={issue.id}
                    data-active={activeIssueId === issue.id}
                    aria-label={t('feedback.markLabel', {
                      index: position,
                      category: issue.category,
                      quote: issue.quote
                    })}
                    aria-current={activeIssueId === issue.id ? 'true' : undefined}
                    onClick={() => onActivate(issue.id)}
                    onMouseEnter={(event) => showTooltip(issue, event.currentTarget, 'hover')}
                    onMouseLeave={() =>
                      setTooltip((current) => (current?.source === 'hover' ? null : current))
                    }
                    onFocus={(event) => showTooltip(issue, event.currentTarget, 'focus')}
                    onBlur={() => setTooltip(null)}
                  >
                    {segment.text}
                    {firstFragment?.start === paragraph.start && firstFragment.index === index && (
                      <sup aria-hidden="true" className="review-mark-number">
                        {String(position).padStart(2, '0')}
                      </sup>
                    )}
                  </button>
                )
              })}
            </p>
          ))}
        </div>
      </div>

      {visibleTooltip && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-30 max-w-[300px] rounded-token bg-ink px-2.5 py-1.5 text-[11px] leading-[1.55] text-card shadow-[var(--shadow-tooltip)]"
          style={{
            left: visibleTooltip.left,
            top: visibleTooltip.top,
            transform:
              visibleTooltip.placement === 'above' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)'
          }}
        >
          <span
            {...proseAttributes(profile.l1)}
            className="prose-script block text-[10px] opacity-70"
          >
            {visibleTooltip.issue.category}
          </span>
          <span {...attributes} className="prose-script mt-0.5 block break-words">
            {visibleTooltip.issue.quote}
          </span>
        </div>
      )}
    </section>
  )
}
