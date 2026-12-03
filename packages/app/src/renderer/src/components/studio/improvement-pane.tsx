import {
  assessImprovement,
  estimatedLevelLabel,
  failureCopy,
  normalizeImprovementReason,
  proseAttributes,
  IMPROVEMENT_REASON_MAX_CHARS,
  SHADOW_ATTEMPT_MAX_CHARS,
  type Document,
  type DocumentVersion,
  type ProfileSettings,
  type ShadowJudgement
} from '@sema/shared'
import { useCallback, useEffect, useId, useRef, useState, type JSX, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { copyLanguageFor } from '../../lib/languages'
import { improvementDiff, type DiffRun } from '../../lib/improvement-diff'
import { mirroredScrollTop } from '../../lib/scroll-sync'
import {
  editShadowAttempt,
  exitShadowSession,
  shadowSessionFor,
  updateShadowSession,
  type ShadowSession
} from '../../lib/shadow-session'
import { shadowVerdictKey } from '../../lib/shadow-verdicts'
import { Button } from '../ui/button'
import { useShadowJudge } from './use-shadow-judge'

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
  onConfirm,
  onCancel
}: ImprovementReasonStripProps): JSX.Element {
  const { t } = useTranslation()
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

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

/** The plain manuscript used where change marks would leak the exemplar. */
function PlainProse({
  text,
  ...attributes
}: {
  text: string
  lang: string
  dir: 'ltr' | 'rtl'
}): JSX.Element {
  return (
    <div {...attributes} className="prose-doc doc-editor review-prose">
      {text.split('\n').map((paragraph, index) => (
        <p key={index}>{paragraph.length === 0 ? <br /> : paragraph}</p>
      ))}
    </div>
  )
}

/**
 * Scroll sync for a reading pair. Each column keeps its own scroll height, so
 * the shared position is a fraction rather than a pixel offset; only the
 * column the reader drives mirrors, so a mirrored scroll never pushes back.
 */
function useColumnScrollSync(
  leftRef: RefObject<HTMLElement | null>,
  rightRef: RefObject<HTMLElement | null>,
  active = true
): void {
  useEffect(() => {
    if (!active) return
    const left = leftRef.current
    const right = rightRef.current
    if (!left || !right) return
    const columns = { left, right }
    const other = { left: 'right', right: 'left' } as const
    type Column = keyof typeof columns
    let driver: Column = 'left'
    const cleanups: (() => void)[] = []

    for (const name of ['left', 'right'] as const) {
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
  }, [active, leftRef, rightRef])
}

export interface ImprovementShadowWritingProps {
  title: string
  text: string
  exemplar: string
  goal: string
  profile: ProfileSettings
  attempt: string
  peekPinned: boolean
  onAttemptChange: (value: string) => void
}

/**
 * The writing state: the exemplar is hidden unless pinned, the original is
 * plain, and the right column is a scratch surface. Nothing here is the
 * document editor; there is no save or apply path back into the draft.
 */
export function ImprovementShadowWriting({
  title,
  text,
  exemplar,
  goal,
  profile,
  attempt,
  peekPinned,
  onAttemptChange
}: ImprovementShadowWritingProps): JSX.Element {
  const { t } = useTranslation()
  const target = proseAttributes(profile.targetLanguage)
  const attemptId = useId()
  const hintId = useId()
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const area = textareaRef.current
    if (!area) return
    area.focus()
    area.setSelectionRange(area.value.length, area.value.length)
  }, [])

  return (
    <div
      data-shadow-writing=""
      className="quiet-scroll flex min-h-0 flex-1 max-[620px]:flex-col max-[620px]:overflow-y-auto"
    >
      <article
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
            {title}
          </h1>
          <PlainProse text={text} {...target} />
        </div>
      </article>

      <article
        aria-label={t('improvement.attemptLabel')}
        className={`quiet-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto max-[620px]:overflow-visible ${
          peekPinned ? 'border-e border-line max-[620px]:border-e-0 max-[620px]:border-b' : ''
        }`}
      >
        <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col px-8 pb-[90px] pt-7 max-[760px]:px-[22px] max-[760px]:pt-6">
          <label htmlFor={attemptId} className="mb-2 text-label tracking-[0.02em] text-ink-3">
            {t('improvement.attemptLabel')}
          </label>
          <h1
            {...target}
            className="prose-script mb-4 text-[22px] font-medium tracking-[-0.005em] text-balance"
          >
            {title}
          </h1>
          <textarea
            id={attemptId}
            ref={textareaRef}
            {...target}
            name="shadow-attempt"
            value={attempt}
            maxLength={SHADOW_ATTEMPT_MAX_CHARS}
            spellCheck={false}
            autoComplete="off"
            aria-describedby={hintId}
            onChange={(event) => onAttemptChange(event.target.value)}
            className="prose-script min-h-[45vh] w-full flex-1 resize-y rounded-token bg-transparent text-body leading-[1.9] text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          />
          <p id={hintId} className="mt-2 text-micro leading-[1.7] text-ink-3">
            {t('improvement.shadowScratchNote')}
          </p>
        </div>
      </article>

      {peekPinned && (
        <article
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
              {title}
            </h1>
            <PlainProse text={exemplar} {...target} />
          </div>
        </article>
      )}
    </div>
  )
}

export interface ImprovementShadowCompareProps {
  title: string
  text: string
  exemplar: string
  goal: string
  profile: ProfileSettings
  attempt: string
}

/**
 * The compare state: plain original | the attempt | the exemplar, with the
 * existing green/grey change grammar between the attempt and the exemplar.
 * Only those two columns scroll together — they are the reading pair.
 */
export function ImprovementShadowCompare({
  title,
  text,
  exemplar,
  goal,
  profile,
  attempt
}: ImprovementShadowCompareProps): JSX.Element {
  const { t } = useTranslation()
  const target = proseAttributes(profile.targetLanguage)
  const attemptRef = useRef<HTMLElement | null>(null)
  const exemplarRef = useRef<HTMLElement | null>(null)
  const diff = improvementDiff(attempt, exemplar)
  useColumnScrollSync(attemptRef, exemplarRef)

  return (
    <div
      data-shadow-compare=""
      className="quiet-scroll flex min-h-0 flex-1 max-[620px]:flex-col max-[620px]:overflow-y-auto"
    >
      <article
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
            {title}
          </h1>
          <PlainProse text={text} {...target} />
        </div>
      </article>

      <article
        ref={attemptRef}
        aria-label={t('improvement.attemptLabel')}
        className="quiet-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto border-e border-line max-[620px]:overflow-visible max-[620px]:border-e-0 max-[620px]:border-b"
      >
        <div className="mx-auto w-full max-w-[640px] px-8 pb-[90px] pt-7 max-[760px]:px-[22px] max-[760px]:pt-6">
          <p className="mb-2 text-label tracking-[0.02em] text-ink-3">
            {t('improvement.attemptLabel')}
          </p>
          <h1
            {...target}
            className="prose-script mb-4 text-[22px] font-medium tracking-[-0.005em] text-balance"
          >
            {title}
          </h1>
          <DiffProse runs={diff.original} side="original" {...target} />
        </div>
      </article>

      <article
        ref={exemplarRef}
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
            {title}
          </h1>
          <DiffProse runs={diff.improved} side="improved" {...target} />
        </div>
      </article>
    </div>
  )
}

export interface ShadowJudgementCardProps {
  profile: ProfileSettings
  judgement: ShadowJudgement
}

/** The one model judgement: a verdict chip and one L1 note, never a rewrite. */
export function ShadowJudgementCard({ profile, judgement }: ShadowJudgementCardProps): JSX.Element {
  const { t } = useTranslation()
  const l1 = proseAttributes(profile.l1)
  return (
    <div
      data-shadow-judgement=""
      className="mx-4 mt-3 rounded-token border border-line bg-card px-4 py-3 max-[620px]:mx-3"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-label font-medium text-ink">{t('improvement.shadowJudgementTitle')}</h3>
        <span className="rounded-token border border-line-strong bg-panel px-2 py-0.5 text-micro text-ink">
          {t(shadowVerdictKey(judgement.verdict))}
        </span>
      </div>
      <p {...l1} className="prose-script mt-1.5 text-caption leading-[1.8] text-ink-2">
        {judgement.noteL1}
      </p>
    </div>
  )
}

/**
 * Mode 2's pane: the normal two-column diff, 自己写一遍's writing and compare
 * states, and the optional judgement card. The original and the goal-level
 * exemplar are equally readable; green marks the exemplar's improved wording
 * and grey marks what it replaced, so the marking only explains what moved.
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
  const [shadow, setShadow] = useState<ShadowSession>(() => shadowSessionFor(version.id))
  const timer = useRef<number | null>(null)
  const originalRef = useRef<HTMLElement | null>(null)
  const improvedRef = useRef<HTMLElement | null>(null)

  const updateShadow = useCallback(
    (patch: Partial<ShadowSession>): void => {
      setShadow(() => updateShadowSession(version.id, patch))
    },
    [version.id]
  )

  const judge = useShadowJudge({
    profileId: profile.id,
    documentId: document.id,
    documentVersionId: version.id,
    attempt: shadow.attempt,
    session: shadow,
    update: updateShadow,
    onAnnounce
  })

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [])

  useColumnScrollSync(originalRef, improvedRef, shadow.stage === null)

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
  const shadowActive = shadow.stage !== null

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

  function enterShadow(): void {
    judge.reset()
    setReasonOpen(false)
    setNotesOpen(true)
    updateShadow({ stage: 'writing' })
  }

  function finishShadow(): void {
    judge.reset()
    updateShadow({ stage: 'compare' })
  }

  function exitShadow(): void {
    if (shadow.judgeRunId) void judge.cancel()
    judge.reset()
    setShadow(() => exitShadowSession(version.id))
  }

  function togglePeek(): void {
    updateShadow({ peekPinned: !shadow.peekPinned })
  }

  function changeAttempt(value: string): void {
    judge.reset()
    setShadow(() => editShadowAttempt(version.id, value))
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

  const judgeFailureCopy = judge.failure ? failureCopy(judge.failure, i18n.language) : null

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
            {shadowActive && (
              <span className="text-micro text-ink-3">{t('improvement.writeOwn')}</span>
            )}
          </div>
          <p className="min-w-0 flex-1 text-[11px] leading-[1.6] text-ink-3">
            {shadow.stage === 'writing' ? t('improvement.shadowLegend') : t('improvement.legend')}
          </p>

          {!shadowActive && (
            <>
              {!incomplete && onImproveAgain && (
                <Button data-primary-action="" disabled={blocked} onClick={beginReason}>
                  {t('feedback.improveAgain')}
                </Button>
              )}
              {!incomplete && (
                <Button data-shadow-entry="" variant="outline" size="sm" onClick={enterShadow}>
                  {t('improvement.writeOwn')}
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
            </>
          )}

          {shadow.stage === 'writing' && (
            <>
              <Button
                data-shadow-peek=""
                variant="outline"
                size="sm"
                aria-pressed={shadow.peekPinned}
                onClick={togglePeek}
              >
                {shadow.peekPinned ? t('improvement.peekHide') : t('improvement.peek')}
              </Button>
              <Button data-shadow-finish="" data-primary-action="" size="sm" onClick={finishShadow}>
                {t('improvement.shadowFinish')}
              </Button>
              <Button data-shadow-exit="" variant="ghost" size="sm" onClick={exitShadow}>
                {t('improvement.shadowExit')}
              </Button>
            </>
          )}

          {shadow.stage === 'compare' && (
            <>
              {judge.judging ? (
                <Button
                  data-shadow-cancel=""
                  variant="outline"
                  size="sm"
                  onClick={() => void judge.cancel()}
                >
                  {t('feedback.cancel')}
                </Button>
              ) : judge.failure ? null : (
                <Button
                  data-shadow-judge=""
                  data-primary-action=""
                  size="sm"
                  disabled={shadow.attempt.trim().length === 0}
                  onClick={() => void judge.start()}
                >
                  {t('improvement.judgeShadow')}
                </Button>
              )}
              <Button data-shadow-exit="" variant="ghost" size="sm" onClick={exitShadow}>
                {t('improvement.shadowExit')}
              </Button>
            </>
          )}
        </div>
        {reasonOpen && <ImprovementReasonStrip onConfirm={confirmReason} onCancel={cancelReason} />}
      </div>

      {payload.reason && !reasonOpen && (
        <p className="shrink-0 border-b border-line px-4 py-1.5 text-micro leading-[1.7] text-ink-3 max-[620px]:px-3">
          {t('improvement.reasonStored', { reason: payload.reason })}
        </p>
      )}

      {incomplete && !shadowActive && (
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

      {shadow.stage === 'writing' ? (
        <ImprovementShadowWriting
          title={document.meta.title}
          text={version.text}
          exemplar={payload.text}
          goal={goal}
          profile={profile}
          attempt={shadow.attempt}
          peekPinned={shadow.peekPinned}
          onAttemptChange={changeAttempt}
        />
      ) : shadow.stage === 'compare' ? (
        <ImprovementShadowCompare
          title={document.meta.title}
          text={version.text}
          exemplar={payload.text}
          goal={goal}
          profile={profile}
          attempt={shadow.attempt}
        />
      ) : (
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
      )}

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

        {shadow.stage === 'compare' && shadow.judgement && (
          <ShadowJudgementCard profile={profile} judgement={shadow.judgement} />
        )}

        {shadow.stage === 'compare' && judge.judging && (
          <div
            data-shadow-judge-card=""
            className="mx-4 mt-3 rounded-token border border-line bg-card px-4 py-3 max-[620px]:mx-3"
          >
            <h3 className="text-label font-medium text-ink">
              {t('improvement.shadowJudgementTitle')}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-caption text-ink-2">{t('improvement.judgingShadow')}</span>
            </div>
            {judge.slow && (
              <p className="mt-1.5 text-label leading-[1.8] text-ink-3">{t('feedback.slow')}</p>
            )}
          </div>
        )}

        {shadow.stage === 'compare' && judge.failure && judgeFailureCopy && (
          <div
            data-shadow-judge-card=""
            className="mx-4 mt-3 rounded-token border border-line bg-card px-4 py-3 max-[620px]:mx-3"
          >
            <h3 className="text-label font-medium text-ink">
              {t('improvement.shadowJudgementTitle')}
            </h3>
            <p className="mt-1 text-caption font-medium text-feedback">
              {judgeFailureCopy.headline}
            </p>
            <p className="mt-0.5 text-caption leading-[1.8] text-ink-2">
              {judgeFailureCopy.sentence}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void judge.start()}>
                {t('improvement.shadowRetry')}
              </Button>
            </div>
          </div>
        )}

        {shadow.stage === 'compare' && judge.cancelled && (
          <div
            data-shadow-judge-card=""
            className="mx-4 mt-3 rounded-token border border-line bg-card px-4 py-3 max-[620px]:mx-3"
          >
            <h3 className="text-label font-medium text-ink">
              {t('improvement.shadowJudgementTitle')}
            </h3>
            <p className="mt-1 text-caption text-ink-2">{t('feedback.cancelled')}</p>
          </div>
        )}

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
