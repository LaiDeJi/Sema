import {
  DOCUMENT_TARGET_MAX,
  DOCUMENT_TARGET_MIN,
  DOCUMENT_TARGET_STEP,
  DOCUMENT_TITLE_MAX,
  TOPIC_PROMPT_MAX,
  clampDocumentTarget,
  levelFor,
  proseAttributes,
  suggestedPracticeMinimum,
  targetUnit,
  type DocumentCreateDraft,
  type DocumentKind,
  type ProfileSettings,
  type ScenarioId,
  type TopicCandidate
} from '@sema/shared'
import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { unitLabel as writingUnitLabel } from '../../lib/documents'
import { copyLanguageFor } from '../../lib/languages'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'

/**
 * What a topic handoff (#26) may prefill. The candidate and batch time travel
 * beside the draft, never inside it; main writes them as `meta.topic`.
 */
export interface NewDocumentPrefill {
  title?: string
  targetWords?: number
  scenarioId?: ScenarioId
  topic?: {
    candidate: TopicCandidate
    generatedAt: string
  }
  /** 自拟题目 (ADR-0011): the learner writes the topic prompt themselves. */
  ownTopic?: {
    prompt?: string
  }
}

/** One form submission; a topic prefill adds the block main stores as metadata. */
export interface NewDocumentSubmission {
  draft: DocumentCreateDraft
  topic?: {
    candidate: TopicCandidate
    generatedAt: string
  }
  /** 自拟题目: main creates the practice document carrying this topic. */
  ownTopic?: {
    title?: string
    prompt: string
    targetWords: number
  }
}

export interface NewDocumentPanelProps {
  profile: ProfileSettings
  /** #26's `用这篇` passes a prefill; the fresh `＋新文档` panel passes none. */
  prefill?: NewDocumentPrefill | null
  onClose: () => void
  onGoToTopics: () => void
  onCreate: (submission: NewDocumentSubmission) => Promise<void>
}

const FIELD_CLASS =
  'w-full rounded-token border border-line-strong bg-card px-[11px] py-[9px] text-body text-ink placeholder:text-ink-3/75 focus-ring'

const CHIP_CLASS =
  'inline-flex items-center justify-center gap-1 rounded-full border px-3 py-1 text-label transition-colors focus-ring'

const STEP_BUTTON_CLASS =
  'grid h-9 w-9 shrink-0 place-items-center rounded-token border border-line-strong text-control leading-none text-ink transition-colors hover:bg-hover focus-ring disabled:pointer-events-none disabled:opacity-45'

/** A selected chip still reacts to hover; the accent hover stays in the family. */
const SELECTED_CLASS = 'border-accent bg-accent text-accent-ink hover:bg-accent-hover'
const UNSELECTED_CLASS = 'border-line-strong bg-card text-ink-2 hover:bg-hover'

/**
 * The only creation path (#19, docs/design/new-document-panel.md). A topic
 * prefill (#26) sets `练习` itself; a manual `练习` without a topic points at
 * 选题 instead of inventing a prompt.
 */
export function NewDocumentPanel({
  profile,
  prefill = null,
  onClose,
  onGoToTopics,
  onCreate
}: NewDocumentPanelProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const titleId = useId()
  const headingId = useId()
  const titleRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const creatingRef = useRef(false)
  const onCloseRef = useRef(onClose)

  const suggested = suggestedPracticeMinimum(profile.level.framework, profile.level.level)
  const level = levelFor(profile.level.framework, profile.level.level)
  const copy = copyLanguageFor(i18n.language)
  const labelLanguage = copy === 'zh-CN' ? 'zh' : 'en'
  const unit = targetUnit(profile.targetLanguage)
  const topic = prefill?.topic ?? null
  const hasTopic = topic !== null
  const ownTopicMode = prefill?.ownTopic !== undefined
  const [ownPrompt, setOwnPrompt] = useState(prefill?.ownTopic?.prompt ?? '')
  const [title, setTitle] = useState(prefill?.title ?? '')
  const [kind, setKind] = useState<DocumentKind>(hasTopic || ownTopicMode ? 'practice' : 'free')
  const [custom, setCustom] = useState(
    prefill?.targetWords !== undefined && prefill.targetWords !== suggested
  )
  const [customText, setCustomText] = useState(
    String(clampDocumentTarget(prefill?.targetWords ?? suggested))
  )
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState(false)

  const customTarget = clampDocumentTarget(Number(customText))
  const targetWords = custom ? customTarget : suggested
  const practiceBlocked = kind === 'practice' && !hasTopic && !ownTopicMode
  const ownPromptMissing = ownTopicMode && ownPrompt.trim().length === 0
  const unitText = writingUnitLabel(t, profile.targetLanguage, unit, targetWords)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  // Modal isolation matching the Settings window: focus enters the panel,
  // Tab stays inside it, the app behind is inert, and closing restores the
  // element that opened it.
  useEffect(() => {
    returnFocusRef.current = document.activeElement as HTMLElement | null
    const appRoot = document.getElementById('root')
    appRoot?.setAttribute('inert', '')
    const frame = window.requestAnimationFrame(() => titleRef.current?.focus())

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        if (creatingRef.current) return
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const root = dialogRef.current
      if (!root) return
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0)
      if (focusable.length === 0) {
        event.preventDefault()
        root.focus()
        return
      }
      const first = focusable[0]!
      const last = focusable[focusable.length - 1]!
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKeyDown)
      appRoot?.removeAttribute('inert')
      returnFocusRef.current?.focus()
    }
  }, [])

  function step(delta: number): void {
    setCustom(true)
    setCustomText(String(clampDocumentTarget(customTarget + delta)))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (creatingRef.current || practiceBlocked || ownPromptMissing) return

    creatingRef.current = true
    setCreating(true)
    setCreateError(false)
    try {
      await onCreate({
        draft: {
          title: title.trim() || t('documents.untitled'),
          kind,
          targetWords,
          ...(kind === 'practice' && prefill?.scenarioId !== undefined
            ? { scenarioId: prefill.scenarioId }
            : {})
        },
        ...(kind === 'practice' && topic ? { topic } : {}),
        ...(ownTopicMode
          ? {
              ownTopic: {
                ...(title.trim() ? { title: title.trim() } : {}),
                prompt: ownPrompt.trim(),
                targetWords
              }
            }
          : {})
      })
    } catch {
      creatingRef.current = false
      setCreating(false)
      setCreateError(true)
    }
  }

  return createPortal(
    <div
      className="bg-scrim/34 fixed inset-0 z-50 flex items-center justify-center p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !creatingRef.current) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className="flex max-h-[calc(100vh-2rem)] w-full max-w-[480px] flex-col overflow-hidden rounded-token border border-line-strong bg-card shadow-[var(--shadow-dialog)] focus:outline-none"
      >
        <h2
          id={headingId}
          className="shrink-0 px-5 pb-3 pt-5 text-section font-medium tracking-[-0.01em]"
        >
          {t('documents.title')}
        </h2>

        <form
          autoComplete="off"
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="quiet-scroll min-h-0 flex-1 overflow-y-auto px-5">
            <div className="mb-[13px]">
              <label htmlFor={titleId} className="small-label mb-[5px] block">
                {t('documents.titleLabel')}{' '}
                <span className="opacity-75">{t('documents.optional')}</span>
              </label>
              <input
                ref={titleRef}
                id={titleId}
                name="document-title"
                className={FIELD_CLASS}
                value={title}
                maxLength={DOCUMENT_TITLE_MAX}
                placeholder={t('documents.untitled')}
                autoComplete="off"
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>

            {ownTopicMode && (
              <div className="mb-[15px]">
                <label htmlFor="own-topic-prompt" className="small-label mb-[5px] block">
                  {t('documents.ownTopicPromptLabel')}
                </label>
                <textarea
                  id="own-topic-prompt"
                  name="own-topic-prompt"
                  className={cn(FIELD_CLASS, 'min-h-[84px] resize-y')}
                  value={ownPrompt}
                  maxLength={TOPIC_PROMPT_MAX}
                  placeholder={t('documents.ownTopicPromptPlaceholder')}
                  autoComplete="off"
                  onChange={(event) => setOwnPrompt(event.target.value)}
                />
                <p className="mt-2 text-label leading-[1.7] text-ink-3">
                  {ownPromptMissing
                    ? t('documents.ownTopicRequired')
                    : t('documents.ownTopicPromptHint')}
                </p>
              </div>
            )}

            <div className="mb-[15px]">
              <p className="small-label mb-[5px]">{t('documents.type')}</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('documents.type')}>
                {(['free', 'practice'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={kind === option}
                    className={cn(CHIP_CLASS, kind === option ? SELECTED_CLASS : UNSELECTED_CLASS)}
                    disabled={ownTopicMode}
                    onClick={() => setKind(option)}
                  >
                    {option === 'free' ? t('documents.free') : t('documents.practice')}
                  </button>
                ))}
              </div>
              {practiceBlocked && (
                <p className="mt-2 text-label leading-[1.7] text-ink-3">
                  {t('documents.practiceNeedsTopic')}{' '}
                  <button
                    type="button"
                    className="underline underline-offset-2 transition-colors hover:text-ink focus-ring"
                    onClick={onGoToTopics}
                  >
                    {t('documents.goToTopics')}
                  </button>
                </p>
              )}
            </div>

            {kind === 'practice' && topic && (
              <section
                aria-label={t('documents.topicBlock')}
                className="mb-[18px] rounded-token border border-line bg-panel px-3.5 py-3"
              >
                <p className="small-label mb-1.5">{t('documents.topicBlock')}</p>
                <p
                  {...proseAttributes(profile.targetLanguage)}
                  className="prose-script text-control leading-[1.8] text-ink"
                >
                  {topic.candidate.prompt}
                </p>
                <p
                  {...proseAttributes(profile.l1)}
                  className="prose-script mt-2 border-s-2 border-line-strong ps-2.5 text-label leading-[1.75] text-ink-3"
                >
                  {topic.candidate.whyL1}
                </p>
              </section>
            )}

            <div className="mb-[18px]">
              <div className="mb-[5px] flex items-center gap-2">
                <p className="small-label">{t('documents.target')}</p>
                <span className="ms-auto text-micro tabular-nums text-ink-3">{unitText}</span>
              </div>

              <button
                type="button"
                aria-pressed={!custom}
                className={cn(
                  'flex w-full items-center gap-2 rounded-token border px-3 py-2 text-start text-control transition-colors focus-ring',
                  !custom ? SELECTED_CLASS : 'border-line-strong bg-card text-ink hover:bg-hover'
                )}
                onClick={() => setCustom(false)}
              >
                <span>
                  {t('documents.suggested', {
                    target: suggested,
                    band: level.label[labelLanguage]
                  })}
                </span>
              </button>

              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={custom}
                  className={cn(CHIP_CLASS, custom ? SELECTED_CLASS : UNSELECTED_CLASS)}
                  onClick={() => setCustom(true)}
                >
                  {t('documents.custom')}
                </button>

                {custom && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className={STEP_BUTTON_CLASS}
                      aria-label={t('documents.decrease')}
                      disabled={customTarget <= DOCUMENT_TARGET_MIN}
                      onClick={() => step(-DOCUMENT_TARGET_STEP)}
                    >
                      −
                    </button>
                    <input
                      className="w-[74px] rounded-token border border-line-strong bg-card px-2 py-1.5 text-center text-control text-ink tabular-nums focus-ring"
                      name="document-target-words"
                      inputMode="numeric"
                      value={customText}
                      aria-label={t('documents.customTarget')}
                      autoComplete="off"
                      onChange={(event) => setCustomText(event.target.value.replace(/[^\d]/g, ''))}
                      onBlur={() => setCustomText(String(customTarget))}
                    />
                    <button
                      type="button"
                      className={STEP_BUTTON_CLASS}
                      aria-label={t('documents.increase')}
                      disabled={customTarget >= DOCUMENT_TARGET_MAX}
                      onClick={() => step(DOCUMENT_TARGET_STEP)}
                    >
                      ＋
                    </button>
                    <span className="text-micro text-ink-3">{t('documents.range')}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="sticky bottom-0 z-10 flex shrink-0 items-center gap-2 border-t border-line bg-card px-5 py-3">
            {createError && (
              <p
                className="me-auto border-s-2 border-feedback ps-2 text-label leading-[1.6] text-feedback"
                role="alert"
              >
                {t('documents.createError')}
              </p>
            )}
            <div className="ms-auto flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={creating}
                onClick={onClose}
              >
                {t('connection.cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={creating || practiceBlocked || ownPromptMissing}
                aria-busy={creating || undefined}
              >
                {creating ? t('documents.creating') : t('documents.start')}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  )
}
