import type { LanguageId, TopicDocumentBlock } from '@sema/shared'
import { proseAttributes } from '@sema/shared'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/utils'

export interface TopicBriefProps {
  topic: TopicDocumentBlock
  targetLanguage: LanguageId
  l1: LanguageId
  /** Expanded on creation; collapsed when reopening a started document (#26). */
  defaultOpen: boolean
}

/**
 * The topic prompt and why-line above the writing surface (#26). Both are
 * document metadata: neither is TipTap content, and the example opening is not
 * shown here at all, so it can never be copied into the draft by accident.
 */
export function TopicBrief({
  topic,
  targetLanguage,
  l1,
  defaultOpen
}: TopicBriefProps): JSX.Element {
  const { t } = useTranslation()
  const [open, setOpen] = useState(defaultOpen)
  const target = proseAttributes(targetLanguage)
  const l1Attrs = proseAttributes(l1)

  return (
    <section
      aria-label={t('documents.topicBlock')}
      className="mb-6 rounded-token border border-line bg-panel"
    >
      <div className="flex items-center gap-1 pe-2">
        <button
          type="button"
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-token py-2.5 pe-1.5 ps-3.5 text-start focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          onClick={() => setOpen((value) => !value)}
        >
          <span className="text-[11px] tracking-[0.02em] text-ink-3">
            {t('documents.topicBlock')}
          </span>
          <span
            aria-hidden="true"
            className={cn('ms-auto text-[11px] text-ink-3', open && 'rotate-180')}
          >
            ▾
          </span>
        </button>
      </div>

      {open && (
        <div className="border-t border-line px-3.5 py-3">
          <p {...target} className="prose-script text-control leading-[1.8] text-ink">
            {topic.prompt}
          </p>
          <p
            {...l1Attrs}
            className="prose-script mt-2 border-s-2 border-line-strong ps-2.5 text-label leading-[1.75] text-ink-3"
          >
            {topic.whyL1}
          </p>
        </div>
      )}
    </section>
  )
}
