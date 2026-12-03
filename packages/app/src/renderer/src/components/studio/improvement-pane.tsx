import {
  assessImprovement,
  estimatedLevelLabel,
  normalizeImprovementReason,
  proseAttributes,
  IMPROVEMENT_REASON_MAX_CHARS,
  type Document,
  type DocumentVersion,
  type ProfileSettings
} from '@sema/shared'
import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { copyLanguageFor } from '../../lib/languages'
import { improvementDiff, type DiffRun } from '../../lib/improvement-diff'
import { mirroredScrollTop } from '../../lib/scroll-sync'
import { Button } from '../ui/button'

export interface ImprovementPaneProps {
  document: Document
  version: DocumentVersion
  profile: ProfileSettings
  onAnnounce: (message: string) => void
  /** Below the practice minimum: a fresh improvement is blocked. */
  blocked?: boolean
  /** Runs a fresh improvement from this complete exemplar. */
  onImproveAgain?: (reason?: string) => void
  /** Improves again; offered for a stored incomplete improvement. */
  onRegenerate?: (reason?: string) => void
}

export interface ImprovementReasonStripProps {
  open: boolean
  onConfirm: (reason: string | undefined) => void
  onCancel: () => void
}

/**
 * The optional re-run guidance. It is part of the pane header, not a modal, and
 * it never starts a call by itself: confirm runs the improvement, cancel only
 * collapses the strip. The input accepts any language and is capped, never
 * language-checked.
 */
export function ImprovementReasonStrip({
  open,
  onConfirm,
  onCancel
}: ImprovementReasonStripProps): JSX.Element | null {
  const { t } = useTranslation()
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  if (!open) return null

  return (
    <form
      className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2 max-[620px]:px-3"
      onSubmit={(event) => {
        event.preventDefault()
        onConfirm(normalizeImprovementReason(value))
      }}
    >
      <label htmlFor={inputId} className="shrink-0 text-micro text-ink-3">
        {t('improvement.reasonLabel')}
      </label>
      <input
        id={inputId}
        ref={inputRef}
        type="text"
        dir="auto"
        name="improvement-reason"
        value={value}
        maxLength={IMPROVEMENT_REASON_MAX_CHARS}
        autoComplete="off"
        spellCheck={false}
        placeholder={t('improvement.reasonPlaceholder')}
        onChange={(event) => setValue(event.target.value)}
        className="min-w-0 flex-1 rounded-token border border-line-strong bg-card px-2.5 py-1.5 text-caption text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
      />
      <Button type="submit" size="sm">
        {t('improvement.reasonConfirm')}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
        {t('improvement.reasonCancel')}
      </Button>
    </form>
  )
}

function DiffProse({
  runs,
  side,
  ...attributes
}: {
  runs: readonly DiffRun[]
  side: 'original' | 'improved'
  lang: string
  dir: 'ltr' | 'rtl'
}): JSX.Element {
  const paragraphs: DiffRun[][] = [[]]
  for (const run of runs) {
    const lines = run.text.split('\n')
    lines.forEach((line, index) => {
      if (index > 0) paragraphs.push([])
      if (line.length > 0) paragraphs[paragraphs.length - 1]!.push({ ...run, text: line })
    })
  }

  return (
    <div {...attributes} className="prose-doc doc-editor review-prose">
      {paragraphs.map((paragraph, paragraphIndex) => (
        <p key={paragraphIndex}>
          {paragraph.length === 0 && <br />}
          {paragraph.map((run, runIndex) =>
            run.changed ? (
              <span
                key={runIndex}
                className={side === 'original' ? 'improve-removed' : 'improve-inserted'}
              >
                {run.text}
              </span>
            ) : (
              <span key={runIndex}>{run.text}</span>
            )
          )}
        </p>
      ))}
    </div>
  )
}

/**
 * Mode 2's two-column manuscript. The original and the goal-level exemplar are
 * equally readable; green marks the exemplar's improved wording and grey marks
 * what it replaced, so the marking only explains what moved.
 * Teaching notes are L1 prose in a collapsible strip. Copy is the only action:
 * there is no Accept, no Apply, and no path back into the live draft.
 */
export function ImprovementPane({
  document,
  version,
  profile,
  onAnnounce,
  blocked = false,
  onImproveAgain,
  onRegenerate
}: ImprovementPaneProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const improvement = version.improvement
  const [notesOpen, setNotesOpen] = useState(true)
  const [copied, setCopied] = useState<'text' | 'notes' | null>(null)
  const [reasonOpen, setReasonOpen] = useState(false)
  const timer = useRef<number | null>(null)
  const originalRef = useRef<HTMLElement | null>(null)
  const improvedRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [])

  // One reader, two columns: whichever column they drive (pointer, wheel,
  // touch, or focus inside) mirrors its scroll fraction onto the other. A
  // mirrored scroll never pushes back, so the columns cannot bounce.
  useEffect(() => {
    const original = originalRef.current
    const improved = improvedRef.current
    if (!original || !improved) return
    const columns = { original, improved }
    const other = { original: 'improved', improved: 'original' } as const
    type Column = keyof typeof columns
    let driver: Column = 'original'
    const cleanups: (() => void)[] = []

    for (const name of ['original', 'improved'] as const) {
      const column = columns[name]
      const drive = (): void => {
        driver = name
      }
      const onScroll = (): void => {
        if (driver !== name) return
        const target = columns[other[name]]
        const next = mirroredScrollTop(column, target)
        if (Math.abs(target.scrollTop - next) <= 1) return
        target.scrollTop = next
      }
      column.addEventListener('pointerenter', drive)
      column.addEventListener('pointerdown', drive)
      column.addEventListener('wheel', drive, { passive: true })
      column.addEventListener('touchstart', drive, { passive: true })
      column.addEventListener('focusin', drive)
      column.addEventListener('scroll', onScroll, { passive: true })
      cleanups.push(() => {
        column.removeEventListener('pointerenter', drive)
        column.removeEventListener('pointerdown', drive)
        column.removeEventListener('wheel', drive)
        column.removeEventListener('touchstart', drive)
        column.removeEventListener('focusin', drive)
        column.removeEventListener('scroll', onScroll)
      })
    }

    return () => {
      for (const cleanup of cleanups) cleanup()
    }
  }, [])

  if (!improvement) {
    return (
      <section
        aria-label={t('improvement.label')}
        className="grid min-w-0 flex-1 place-items-center px-6 py-10"
      >
        <p className="text-[12.5px] text-ink-3">{t('feedback.unavailableTitle')}</p>
      </section>
    )
  }

  const payload = improvement
  const copyLanguage = copyLanguageFor(i18n.language)
  const labelLanguage = copyLanguage === 'zh-CN' ? 'zh' : 'en'
  const diff = improvementDiff(version.text, payload.text)
  const target = proseAttributes(profile.targetLanguage)
  const l1 = proseAttributes(profile.l1)
  const goal = estimatedLevelLabel(payload.goalLevel, labelLanguage)
  // Legacy short improvements stay readable in history, but never look like a
  // complete model or offer copying. New improvements are screened before save.
  const assessment = assessImprovement({
    sourceText: version.text,
    improvedText: payload.text,
    notesL1: payload.notesL1,
    unit: document.meta.unit
  })
  // Quote failures are droppable for new runs; a legacy saved version that
  // still contains one stays incomplete rather than presenting it as valid.
  const incomplete = !assessment.complete || assessment.droppedNotes.length > 0

  // The strip is a reveal, never a run: confirm is the only path that calls
  // the model, and an incomplete saved improvement uses its own regenerate.
  function beginReason(): void {
    setReasonOpen(true)
  }

  function confirmReason(reason: string | undefined): void {
    setReasonOpen(false)
    if (incomplete) onRegenerate?.(reason)
    else onImproveAgain?.(reason)
  }

  function cancelReason(): void {
    setReasonOpen(false)
  }

  async function copy(kind: 'text' | 'notes'): Promise<void> {
    if (incomplete) return
    const value =
      kind === 'text' ? payload.text : payload.notesL1.map((note) => `• ${note}`).join('\n')
    try {
      await navigator.clipboard.writeText(value)
      setCopied(kind)
      onAnnounce(t(kind === 'text' ? 'improvement.copiedText' : 'improvement.copiedNotes'))
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(null), 1600)
    } catch {
      // Clipboard permission refused: leave the label unchanged, never fail the view.
    }
  }

  return (
    <section
      aria-label={t('improvement.label')}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <div className="shrink-0 border-b border-line">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 max-[620px]:px-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="text-control font-medium text-ink">{t('improvement.title')}</h2>
            <span className="text-micro tabular-nums text-ink-3">{goal}</span>
          </div>
          <p className="min-w-0 flex-1 text-[11px] leading-[1.6] text-ink-3">
            {t('improvement.legend')}
          </p>
          {!incomplete && onImproveAgain && (
            <Button data-primary-action="" disabled={blocked} onClick={beginReason}>
              {t('feedback.improveAgain')}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={incomplete}
            onClick={() => void copy('text')}
          >
            {copied === 'text' ? t('feedback.copied') : t('improvement.copyText')}
          </Button>
        </div>
        {reasonOpen && (
          <ImprovementReasonStrip open onConfirm={confirmReason} onCancel={cancelReason} />
        )}
      </div>

      {payload.reason && !reasonOpen && (
        <p className="shrink-0 border-b border-line px-4 py-1.5 text-micro leading-[1.7] text-ink-3 max-[620px]:px-3">
          {t('improvement.reasonStored', { reason: payload.reason })}
        </p>
      )}

      {incomplete && (
        <div className="shrink-0 border-b border-line bg-panel px-4 py-2.5 max-[620px]:px-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="min-w-0 flex-1">
              <p className="text-caption font-medium text-ink">
                {t('improvement.incompleteTitle')}
              </p>
              <p className="mt-0.5 text-[11px] leading-[1.7] text-ink-2">
                {t('improvement.incompleteBody')}
              </p>
            </div>
            {onRegenerate && (
              <Button variant="outline" size="sm" onClick={beginReason}>
                {t('improvement.incompleteRegenerate')}
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="quiet-scroll flex min-h-0 flex-1 max-[620px]:flex-col max-[620px]:overflow-y-auto">
        <article
          ref={originalRef}
          aria-label={t('improvement.originalLabel')}
          className="quiet-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto border-e border-line max-[620px]:overflow-visible max-[620px]:border-e-0 max-[620px]:border-b"
        >
          <div className="mx-auto w-full max-w-[640px] px-8 pb-[90px] pt-7 max-[760px]:px-[22px] max-[760px]:pt-6">
            <p className="mb-2 text-label tracking-[0.02em] text-ink-3">
              {t('improvement.originalLabel')}
            </p>
            <h1
              {...target}
              className="prose-script mb-4 text-[22px] font-medium tracking-[-0.005em] text-balance"
            >
              {document.meta.title}
            </h1>
            <DiffProse runs={diff.original} side="original" {...target} />
          </div>
        </article>

        <article
          ref={improvedRef}
          aria-label={t('improvement.improvedLabel')}
          className="quiet-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto max-[620px]:overflow-visible"
        >
          <div className="mx-auto w-full max-w-[640px] px-8 pb-[90px] pt-7 max-[760px]:px-[22px] max-[760px]:pt-6">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <p className="text-label tracking-[0.02em] text-ink-3">
                {t('improvement.improvedLabel')}
              </p>
              <span className="text-micro tabular-nums text-ink-3">
                {t('improvement.goal', { level: goal })}
              </span>
            </div>
            <h1
              {...target}
              className="prose-script mb-4 text-[22px] font-medium tracking-[-0.005em] text-balance"
            >
              {document.meta.title}
            </h1>
            <DiffProse runs={diff.improved} side="improved" {...target} />
          </div>
        </article>
      </div>

      <div className="max-h-[42vh] shrink-0 overflow-y-auto border-t border-line bg-panel max-[620px]:max-h-none">
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 max-[620px]:px-3">
          <button
            type="button"
            aria-expanded={notesOpen}
            className="flex items-baseline gap-2 rounded px-1 py-0.5 text-start text-control font-medium text-ink-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={() => setNotesOpen((open) => !open)}
          >
            <span>{t('improvement.notesTitle')}</span>
            <span className="text-micro tabular-nums text-ink-3">
              {t('improvement.notesCount', { count: payload.notesL1.length })}
            </span>
            <span aria-hidden="true" className="text-[9px] text-ink-3">
              {notesOpen ? '▾' : '▸'}
            </span>
          </button>
          <button
            type="button"
            disabled={incomplete}
            className="ms-auto rounded px-1.5 py-0.5 text-micro text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            onClick={() => void copy('notes')}
          >
            {copied === 'notes' ? t('feedback.copied') : t('improvement.copyNotes')}
          </button>
        </div>
        {payload.notesWithheld !== undefined && payload.notesWithheld > 0 && (
          <p className="px-4 pb-2 text-micro leading-[1.7] text-ink-3 max-[620px]:px-3">
            {t('improvement.notesWithheld', { count: payload.notesWithheld })}
          </p>
        )}
        {notesOpen && (
          <ol className="flex flex-col gap-2 px-4 pb-4 max-[620px]:px-3">
            {payload.notesL1.map((note, index) => (
              <li key={index} className="flex items-baseline gap-2.5">
                <span className="shrink-0 text-micro tabular-nums text-ink-3">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <p {...l1} className="prose-script text-caption leading-[1.85] text-ink-2">
                  {note}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}
