import { useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  SCENARIOS,
  proseAttributes,
  type Document,
  type DocumentVersion,
  type ProfileSettings
} from '@sema/shared'
import { copyLanguageFor } from '../../lib/languages'
import { orderIssues, reviewParagraphs } from '../../lib/review'

export interface ReviewPaneProps {
  document: Document
  version: DocumentVersion
  profile: ProfileSettings
  activeIssueId: string | null
  /** Increments when a card or the queue asks the mark to scroll into view. */
  scrollMarkToken: number
  onActivate: (issueId: string) => void
}

/**
 * The settled report's immutable text, read-only. Marks are focusable buttons
 * with index + category + quote in the accessible name; the active one is the
 * only saturated mark, every other is a dotted underline. No superscripts and
 * no caret: review reads and copies, it never edits.
 */
export function ReviewPane({
  document,
  version,
  profile,
  activeIssueId,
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
  const markRefs = useRef(new Map<string, HTMLButtonElement>())
  const lastScrollToken = useRef(scrollMarkToken)

  useEffect(() => {
    if (scrollMarkToken === lastScrollToken.current) return
    lastScrollToken.current = scrollMarkToken
    if (!activeIssueId) return
    markRefs.current.get(activeIssueId)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [activeIssueId, scrollMarkToken])

  return (
    <section
      aria-label={t('feedback.reportLabel')}
      className="min-w-0 flex-1 overflow-y-auto overscroll-contain"
    >
      <div className="mx-auto w-full max-w-[680px] px-11 pb-[110px] pt-[52px] max-[760px]:px-[22px] max-[760px]:pt-8">
        <p className="mb-3.5 text-[11.5px] tracking-[0.02em] text-ink-3">
          <span>
            {document.meta.kind === 'practice' ? t('doc.practice') : t('doc.free')}
            {scenario ? ` · ${scenario.label[labelLanguage]}` : ''}
          </span>
          <span aria-hidden="true"> · </span>
          <span className="tabular-nums">
            {t('editor.target', {
              target: document.meta.targetWords,
              unit: t(`doc.unit.${document.meta.unit}`, {
                count: document.meta.targetWords
              })
            })}
          </span>
          <span aria-hidden="true"> · </span>
          <span className="tabular-nums">
            {t('editor.count', {
              amount: version.wordCount,
              unit: t(`doc.unit.${document.meta.unit}`, { count: version.wordCount })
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
                if (segment.issueId === null) {
                  return <span key={index}>{segment.text}</span>
                }
                const issue = ordered.find((entry) => entry.id === segment.issueId)
                if (!issue) return <span key={index}>{segment.text}</span>
                const position = (issueIndex.get(issue.id) ?? 0) + 1
                return (
                  <button
                    key={`${segment.issueId}-${index}`}
                    ref={(element) => {
                      if (element && !markRefs.current.has(issue.id)) {
                        markRefs.current.set(issue.id, element)
                      }
                    }}
                    type="button"
                    className="review-mark"
                    data-active={activeIssueId === issue.id}
                    title={`${issue.category}: ${issue.quote}`}
                    aria-label={t('feedback.markLabel', {
                      index: position,
                      category: issue.category,
                      quote: issue.quote
                    })}
                    aria-current={activeIssueId === issue.id ? 'true' : undefined}
                    onClick={() => onActivate(issue.id)}
                  >
                    {segment.text}
                  </button>
                )
              })}
            </p>
          ))}
        </div>
      </div>
    </section>
  )
}
