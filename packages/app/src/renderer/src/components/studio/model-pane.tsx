import { EditorContent, useEditor } from '@tiptap/react'
import {
  IMPROVEMENT_REASON_MAX_CHARS,
  MODEL_TEXT_MAX_CHARS,
  estimatedLevelLabel,
  failureActions,
  failureCopy,
  normalizeImprovementReason,
  proseAttributes,
  type ProfileSettings,
  type RunFailureKind,
  type TipTapDocument,
  type TopicDocumentBlock
} from '@sema/shared'
import { useCallback, useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  attemptToDocument,
  documentToAttempt,
  isBlankProseLine,
  PROSE_LINE_BREAK
} from '../../lib/attempt-prose'
import {
  attemptEditorExtensions,
  maxTextLengthExtension,
  useImeCommitEditorProps
} from '../../lib/editor-paragraph'
import { pastedHtmlToParagraphs } from '../../lib/editor-paste'
import { copyLanguageFor } from '../../lib/languages'
import { improvementDiff, type DiffRun } from '../../lib/improvement-diff'
import {
  editModelAttempt,
  exitModelSession,
  modelSessionFor,
  updateModelSession,
  type ModelPracticeSession
} from '../../lib/model-session'
import { Button } from '../ui/button'
import { useModelAttemptNote } from './use-model-attempt-note'
import type { ModelTextHandle } from './use-model-text'

export interface ModelPaneProps {
  profile: ProfileSettings
  topic: TopicDocumentBlock
  /** False in draft-less studio: the tab offers the `Use this topic` handoff. */
  hasDocument: boolean
  onUseTopic?: () => void
  onAnnounce: (message: string) => void
  onCheckConnection?: (kind?: RunFailureKind) => void
  handle: ModelTextHandle
}

function PlainProse({
  text,
  ...attributes
}: {
  text: string
  lang: string
  dir: 'ltr' | 'rtl'
}): JSX.Element {
  const paragraphs = text.split(PROSE_LINE_BREAK).filter((line) => !isBlankProseLine(line))
  return (
    <div {...attributes} className="prose-doc doc-editor review-prose">
      {paragraphs.map((paragraph, index) => (
        <p key={index}>{paragraph}</p>
      ))}
    </div>
  )
}

function DiffProse({
  runs,
  side,
  ...attributes
}: {
  runs: readonly DiffRun[]
  side: 'attempt' | 'model'
  lang: string
  dir: 'ltr' | 'rtl'
}): JSX.Element {
  const paragraphs: DiffRun[][] = [[]]
  for (const run of runs) {
    const lines = run.text.split(PROSE_LINE_BREAK)
    lines.forEach((line, index) => {
      if (index > 0) paragraphs.push([])
      if (!isBlankProseLine(line)) paragraphs[paragraphs.length - 1]!.push({ ...run, text: line })
    })
  }
  const visible = paragraphs.filter((paragraph) => paragraph.length > 0)
  return (
    <div {...attributes} className="prose-doc doc-editor review-prose">
      {visible.map((paragraph, paragraphIndex) => (
        <p key={paragraphIndex}>
          {paragraph.map((run, runIndex) =>
            run.changed ? (
              <span
                key={runIndex}
                className={side === 'attempt' ? 'improve-removed' : 'improve-inserted'}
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

interface ModelGuidanceStripProps {
  onConfirm: (guidance: string | undefined) => void
  onCancel: () => void
  disabled?: boolean
}

/** The optional generation guidance: a reveal, never a run by itself. */
function ModelGuidanceStrip({
  onConfirm,
  onCancel,
  disabled = false
}: ModelGuidanceStripProps): JSX.Element {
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
        {t('modelText.guidanceLabel')}
      </label>
      <div className="relative min-w-0 flex-1">
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          dir="auto"
          name="model-text-guidance"
          value={value}
          maxLength={IMPROVEMENT_REASON_MAX_CHARS}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('modelText.guidancePlaceholder')}
          onChange={(event) => setValue(event.target.value)}
          className="w-full rounded-token border border-line-strong bg-card px-2.5 py-1.5 pe-16 text-caption text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-micro tabular-nums text-ink-3"
        >
          {value.length} / {IMPROVEMENT_REASON_MAX_CHARS}
        </span>
      </div>
      <Button type="submit" size="sm" disabled={disabled}>
        {t('modelText.guidanceConfirm')}
      </Button>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onCancel}>
        {t('modelText.guidanceCancel')}
      </Button>
    </form>
  )
}

export interface ModelPracticeWritingProps {
  title: string
  modelText: string
  goal: string
  profile: ProfileSettings
  attempt: string
  peekPinned: boolean
  onAttemptChange: (value: string) => void
}

/** The typing state: the model is hidden unless peeked; a scratch surface only. */
export function ModelPracticeWriting({
  title,
  modelText,
  goal,
  profile,
  attempt,
  peekPinned,
  onAttemptChange
}: ModelPracticeWritingProps): JSX.Element {
  const { t } = useTranslation()
  const target = proseAttributes(profile.targetLanguage)
  const hintId = useId()
  const labelId = useId()
  const imeProps = useImeCommitEditorProps()
  const lastAttempt = useRef(attempt)
  const editor = useEditor({
    extensions: [...attemptEditorExtensions(), maxTextLengthExtension(MODEL_TEXT_MAX_CHARS)],
    content: attemptToDocument(attempt),
    editorProps: {
      transformPastedHTML: (html) => pastedHtmlToParagraphs(html),
      ...imeProps,
      attributes: {
        class: 'doc-prose',
        'aria-labelledby': labelId,
        'aria-multiline': 'true',
        'aria-describedby': hintId,
        spellcheck: 'false',
        'data-model-attempt': ''
      }
    },
    onUpdate: ({ editor: instance }) => {
      const next = documentToAttempt(instance.getJSON() as TipTapDocument)
      lastAttempt.current = next
      onAttemptChange(next)
    }
  })

  useEffect(() => {
    if (!editor) return
    editor.commands.focus('end')
  }, [editor])

  useEffect(() => {
    if (!editor || attempt === lastAttempt.current) return
    lastAttempt.current = attempt
    editor.commands.setContent(attemptToDocument(attempt), { emitUpdate: false })
  }, [attempt, editor])

  return (
    <div
      data-model-practise-writing=""
      className="quiet-scroll flex min-h-0 flex-1 max-[620px]:flex-col max-[620px]:overflow-y-auto"
    >
      <article
        aria-label={t('modelText.attemptLabel')}
        className={`quiet-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto max-[620px]:overflow-visible ${
          peekPinned ? 'border-e border-line max-[620px]:border-e-0 max-[620px]:border-b' : ''
        }`}
      >
        <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col px-8 pb-[90px] pt-7 max-[760px]:px-[22px] max-[760px]:pt-6">
          <p id={labelId} className="mb-2 text-label tracking-[0.02em] text-ink-3">
            {t('modelText.attemptLabel')}
          </p>
          <h1
            {...target}
            className="prose-script mb-4 text-[22px] font-medium tracking-[-0.005em] text-balance"
          >
            {title}
          </h1>
          <div {...target} className="prose-doc doc-editor">
            <EditorContent editor={editor} />
          </div>
          <p id={hintId} className="mt-2 text-micro leading-[1.7] text-ink-3">
            {t('modelText.scratchNote')}
          </p>
        </div>
      </article>

      {peekPinned && (
        <article
          aria-label={t('modelText.modelLabel')}
          className="quiet-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto max-[620px]:overflow-visible"
        >
          <div className="mx-auto w-full max-w-[640px] px-8 pb-[90px] pt-7 max-[760px]:px-[22px] max-[760px]:pt-6">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <p className="text-label tracking-[0.02em] text-ink-3">{t('modelText.modelLabel')}</p>
              <span className="text-micro tabular-nums text-ink-3">
                {t('modelText.goal', { level: goal })}
              </span>
            </div>
            <h1
              {...target}
              className="prose-script mb-4 text-[22px] font-medium tracking-[-0.005em] text-balance"
            >
              {title}
            </h1>
            <PlainProse text={modelText} {...target} />
          </div>
        </article>
      )}
    </div>
  )
}

export interface ModelPracticeCompareProps {
  title: string
  modelText: string
  goal: string
  profile: ProfileSettings
  attempt: string
}

/** The local comparison: typed version against the model, side by side. */
export function ModelPracticeCompare({
  title,
  modelText,
  goal,
  profile,
  attempt
}: ModelPracticeCompareProps): JSX.Element {
  const { t } = useTranslation()
  const target = proseAttributes(profile.targetLanguage)
  const diff = improvementDiff(attempt, modelText)

  return (
    <div
      data-model-practise-compare=""
      className="quiet-scroll flex min-h-0 flex-1 max-[620px]:flex-col max-[620px]:overflow-y-auto"
    >
      <article
        aria-label={t('modelText.attemptLabel')}
        className="quiet-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto border-e border-line max-[620px]:overflow-visible max-[620px]:border-e-0 max-[620px]:border-b"
      >
        <div className="mx-auto w-full max-w-[640px] px-8 pb-[90px] pt-7 max-[760px]:px-[22px] max-[760px]:pt-6">
          <p className="mb-2 text-label tracking-[0.02em] text-ink-3">
            {t('modelText.attemptLabel')}
          </p>
          <h1
            {...target}
            className="prose-script mb-4 text-[22px] font-medium tracking-[-0.005em] text-balance"
          >
            {title}
          </h1>
          <DiffProse runs={diff.original} side="attempt" {...target} />
        </div>
      </article>

      <article
        aria-label={t('modelText.modelLabel')}
        className="quiet-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto max-[620px]:overflow-visible"
      >
        <div className="mx-auto w-full max-w-[640px] px-8 pb-[90px] pt-7 max-[760px]:px-[22px] max-[760px]:pt-6">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <p className="text-label tracking-[0.02em] text-ink-3">{t('modelText.modelLabel')}</p>
            <span className="text-micro tabular-nums text-ink-3">
              {t('modelText.goal', { level: goal })}
            </span>
          </div>
          <h1
            {...target}
            className="prose-script mb-4 text-[22px] font-medium tracking-[-0.005em] text-balance"
          >
            {title}
          </h1>
          <DiffProse runs={diff.improved} side="model" {...target} />
        </div>
      </article>
    </div>
  )
}

/**
 * The Model text tab (ADR-0011): a read-only model text for one topic,
 * written at the goal level, with L1 teaching notes and typing practice.
 * Copy-only; nothing here writes a
 * document, a journal event, or an applied rewrite. The attempt lives in
 * renderer session state only.
 */
export function ModelPane({
  profile,
  topic,
  hasDocument,
  onUseTopic,
  onAnnounce,
  onCheckConnection,
  handle
}: ModelPaneProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const [notesOpen, setNotesOpen] = useState(true)
  const [copied, setCopied] = useState<'text' | 'notes' | null>(null)
  const [guidanceOpen, setGuidanceOpen] = useState(false)
  const [session, setSession] = useState<ModelPracticeSession>(() =>
    modelSessionFor(profile.id, topic.key)
  )
  const timer = useRef<number | null>(null)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  // While a run streams, its Cancel is the only surface action and takes
  // focus (the feedback frame's rule); once settling, Cancel withdraws.
  useEffect(() => {
    if (handle.running && !handle.settling) cancelButtonRef.current?.focus()
  }, [handle.running, handle.settling])

  const updateSession = useCallback(
    (patch: Partial<ModelPracticeSession>): void => {
      setSession(() => updateModelSession(profile.id, topic.key, patch))
    },
    [profile.id, topic.key]
  )

  const note = useModelAttemptNote({
    profileId: profile.id,
    topicKey: topic.key,
    attempt: session.attempt,
    session,
    update: updateSession,
    onAnnounce
  })

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [])

  const model = handle.model
  const goal =
    model !== null
      ? estimatedLevelLabel(
          model.goalLevel,
          copyLanguageFor(i18n.language) === 'zh-CN' ? 'zh' : 'en'
        )
      : estimatedLevelLabel(profile.level, copyLanguageFor(i18n.language) === 'zh-CN' ? 'zh' : 'en')
  const target = proseAttributes(profile.targetLanguage)
  const l1 = proseAttributes(profile.l1)
  const practiceActive = session.stage !== null

  function enterPractice(): void {
    note.reset()
    setGuidanceOpen(false)
    updateSession({ stage: 'writing' })
  }

  function finishPractice(): void {
    note.reset()
    updateSession({ stage: 'compare' })
  }

  function exitPractice(): void {
    if (session.noteRunId) void note.cancel()
    note.reset()
    setSession(() => exitModelSession(profile.id, topic.key))
  }

  function changeAttempt(value: string): void {
    note.reset()
    setSession(() => editModelAttempt(profile.id, topic.key, value))
  }

  async function copy(kind: 'text' | 'notes'): Promise<void> {
    if (!model) return
    const value =
      kind === 'text' ? model.text : model.notesL1.map((entry) => `• ${entry}`).join('\n')
    try {
      await navigator.clipboard.writeText(value)
      setCopied(kind)
      onAnnounce(t(kind === 'text' ? 'modelText.copiedText' : 'modelText.copiedNotes'))
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(null), 1600)
    } catch {
      // Clipboard refused: leave the label unchanged, never fail the view.
    }
  }

  const failureCopyText = handle.failure ? failureCopy(handle.failure, i18n.language) : null
  const noteFailureCopy = note.failure ? failureCopy(note.failure, i18n.language) : null

  return (
    <section
      aria-label={t('modelText.label')}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <div className="shrink-0 border-b border-line">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 max-[620px]:px-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="text-control font-medium text-ink">{t('modelText.title')}</h2>
            <span className="text-micro tabular-nums text-ink-3">{goal}</span>
            {practiceActive && (
              <span className="text-micro text-ink-3">{t('modelText.practiseEntry')}</span>
            )}
          </div>
          <p className="min-w-0 flex-1 text-[11px] leading-[1.6] text-ink-3">{topic.prompt}</p>

          {!practiceActive && model && (
            <>
              <Button
                data-generate-another=""
                disabled={handle.running}
                onClick={() => setGuidanceOpen(true)}
              >
                {t('modelText.regenerate')}
              </Button>
              <Button
                data-practise-entry=""
                variant="outline"
                size="sm"
                disabled={handle.running}
                onClick={enterPractice}
              >
                {t('modelText.practiseEntry')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={handle.running}
                onClick={() => void copy('text')}
              >
                {copied === 'text' ? t('feedback.copied') : t('modelText.copyText')}
              </Button>
            </>
          )}

          {!practiceActive && !model && !handle.running && (
            <Button
              data-model-generate=""
              disabled={handle.loading}
              onClick={() => void handle.start()}
            >
              {t('modelText.generate')}
            </Button>
          )}

          {!practiceActive && !hasDocument && onUseTopic && (
            <Button variant="outline" size="sm" disabled={handle.running} onClick={onUseTopic}>
              {t('modelText.useThisTopic')}
            </Button>
          )}

          {session.stage === 'writing' && (
            <>
              <Button
                data-model-peek=""
                variant="outline"
                size="sm"
                aria-pressed={session.peekPinned}
                onClick={() => updateSession({ peekPinned: !session.peekPinned })}
              >
                {session.peekPinned ? t('modelText.peekHide') : t('modelText.peek')}
              </Button>
              <Button data-model-check="" size="sm" onClick={finishPractice}>
                {t('modelText.check')}
              </Button>
              <Button data-model-exit="" variant="ghost" size="sm" onClick={exitPractice}>
                {t('modelText.exit')}
              </Button>
            </>
          )}

          {session.stage === 'compare' && (
            <>
              {note.noting ? (
                <Button
                  data-model-note-cancel=""
                  variant="outline"
                  size="sm"
                  onClick={() => void note.cancel()}
                >
                  {t('feedback.cancel')}
                </Button>
              ) : note.failure || note.blocked ? null : (
                <Button
                  data-model-note-ask=""
                  size="sm"
                  disabled={session.attempt.trim().length === 0}
                  onClick={() => void note.start()}
                >
                  {t('modelText.askNote')}
                </Button>
              )}
              <Button data-model-exit="" variant="ghost" size="sm" onClick={exitPractice}>
                {t('modelText.exit')}
              </Button>
            </>
          )}
        </div>
        {guidanceOpen && !practiceActive && (
          <ModelGuidanceStrip
            disabled={handle.running}
            onConfirm={(guidance) => {
              setGuidanceOpen(false)
              void handle.start(guidance)
            }}
            onCancel={() => setGuidanceOpen(false)}
          />
        )}
      </div>

      {model?.guidance && !guidanceOpen && (
        <p className="shrink-0 border-b border-line px-4 py-1.5 text-micro leading-[1.7] text-ink-3 max-[620px]:px-3">
          {t('modelText.guidanceStored', { guidance: model.guidance })}
        </p>
      )}

      {/* A failed/blocked re-run keeps the stored model readable and
          practicable: the failure becomes a quiet strip, never a panel
          replacing the kept text. Retry reuses the run's guidance. */}
      {model && !practiceActive && handle.failure && failureCopyText && (
        <div className="shrink-0 border-b border-line px-4 py-2.5 max-[620px]:px-3">
          <div className="border-s-2 border-feedback py-0.5 ps-3 text-start">
            <p className="text-control font-medium text-feedback">{failureCopyText.headline}</p>
            <p className="mt-1 text-caption leading-[1.8] text-ink-2">{failureCopyText.sentence}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {failureActions(handle.failure.kind).map((action, index) =>
                action === 'retry' ? (
                  <Button
                    key={action}
                    variant={index === 0 ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => void handle.start(handle.guidance)}
                  >
                    {t('feedback.retry')}
                  </Button>
                ) : (
                  <Button
                    key={action}
                    variant={index === 0 ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => onCheckConnection?.(handle.failure?.kind)}
                  >
                    {t('feedback.checkConnection')}
                  </Button>
                )
              )}
            </div>
          </div>
        </div>
      )}
      {model && !practiceActive && handle.blocked && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line px-4 py-2 max-[620px]:px-3">
          <p className="text-caption text-ink-2">{t('topics.blocked')}</p>
          <Button variant="outline" size="sm" onClick={() => onCheckConnection?.()}>
            {t('feedback.checkConnection')}
          </Button>
        </div>
      )}

      {handle.loading && !model ? (
        <div className="grid min-w-0 flex-1 place-items-center px-6">
          <p className="text-[12.5px] text-ink-3">{t('documents.loading')}</p>
        </div>
      ) : handle.blocked && !model ? (
        <div className="grid min-w-0 flex-1 place-items-center px-6 py-10">
          <div className="w-full max-w-[440px] rounded-token border border-dashed border-line-strong bg-card px-6 py-7 text-center">
            <p className="text-control font-medium text-ink">{t('topics.blocked')}</p>
            <div className="mt-4">
              <Button variant="outline" size="sm" onClick={() => onCheckConnection?.()}>
                {t('feedback.checkConnection')}
              </Button>
            </div>
          </div>
        </div>
      ) : handle.failure && failureCopyText && !model ? (
        <div className="grid min-w-0 flex-1 place-items-center px-6 py-10">
          <div className="w-full max-w-[440px]">
            <div className="border-s-2 border-feedback py-0.5 ps-3 text-start">
              <p className="text-control font-medium text-feedback">{failureCopyText.headline}</p>
              <p className="mt-1 text-caption leading-[1.8] text-ink-2">
                {failureCopyText.sentence}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {failureActions(handle.failure.kind).map((action, index) =>
                  action === 'retry' ? (
                    <Button
                      key={action}
                      variant={index === 0 ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => void handle.start(handle.guidance)}
                    >
                      {t('feedback.retry')}
                    </Button>
                  ) : (
                    <Button
                      key={action}
                      variant={index === 0 ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => onCheckConnection?.(handle.failure?.kind)}
                    >
                      {t('feedback.checkConnection')}
                    </Button>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      ) : !model ? (
        <div className="quiet-scroll grid min-h-0 flex-1 place-items-center overflow-y-auto px-6 py-10">
          <div className="w-full max-w-[440px] rounded-token border border-dashed border-line-strong bg-card px-6 py-7 text-center">
            <p className="text-control font-medium text-ink">{t('modelText.emptyTitle')}</p>
            <p className="mt-2 text-[12.5px] leading-[1.8] text-ink-2">
              {t('modelText.emptyBody')}
            </p>
            {handle.cancelled && (
              <p className="mt-2 text-micro text-ink-3">{t('feedback.cancelled')}</p>
            )}
            <div className="mt-5">
              <Button onClick={() => void handle.start()}>{t('modelText.generate')}</Button>
            </div>
          </div>
        </div>
      ) : session.stage === 'writing' ? (
        <ModelPracticeWriting
          title={topic.title}
          modelText={model.text}
          goal={goal}
          profile={profile}
          attempt={session.attempt}
          peekPinned={session.peekPinned}
          onAttemptChange={changeAttempt}
        />
      ) : session.stage === 'compare' ? (
        <ModelPracticeCompare
          title={topic.title}
          modelText={model.text}
          goal={goal}
          profile={profile}
          attempt={session.attempt}
        />
      ) : (
        <div className="quiet-scroll min-h-0 flex-1 overflow-y-auto">
          <article className="mx-auto w-full max-w-[680px] px-8 pb-[90px] pt-7 max-[760px]:px-[22px] max-[760px]:pt-6">
            <h1
              {...target}
              className="prose-script mb-4 text-[22px] font-medium tracking-[-0.005em] text-balance"
            >
              {topic.title}
            </h1>
            <PlainProse text={model.text} {...target} />
          </article>
        </div>
      )}

      {model && (
        <div className="max-h-[42vh] shrink-0 overflow-y-auto border-t border-line bg-panel max-[620px]:max-h-none">
          <div className="flex flex-wrap items-center gap-2 px-4 py-2 max-[620px]:px-3">
            <button
              type="button"
              aria-expanded={notesOpen}
              disabled={handle.running}
              className="flex items-baseline gap-2 rounded px-1 py-0.5 text-start text-control font-medium text-ink-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45"
              onClick={() => setNotesOpen((open) => !open)}
            >
              <span>{t('modelText.notesTitle')}</span>
              <span className="text-micro tabular-nums text-ink-3">
                {t('modelText.notesCount', { count: model.notesL1.length })}
              </span>
              <span aria-hidden="true" className="text-[9px] text-ink-3">
                {notesOpen ? '▾' : '▸'}
              </span>
            </button>
            <button
              type="button"
              disabled={handle.running}
              className="ms-auto rounded px-1.5 py-0.5 text-micro text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45"
              onClick={() => void copy('notes')}
            >
              {copied === 'notes' ? t('feedback.copied') : t('modelText.copyNotes')}
            </button>
          </div>

          {session.stage === 'compare' && session.note && (
            <div
              data-model-attempt-note=""
              className="mx-4 mt-3 rounded-token border border-line bg-card px-4 py-3 max-[620px]:mx-3"
            >
              <h3 className="text-label font-medium text-ink">{t('modelText.noteTitle')}</h3>
              <p {...l1} className="prose-script mt-1.5 text-caption leading-[1.8] text-ink-2">
                {session.note.noteL1}
              </p>
            </div>
          )}

          {session.stage === 'compare' && note.noting && (
            <div
              data-model-attempt-note-card=""
              className="mx-4 mt-3 rounded-token border border-line bg-card px-4 py-3 max-[620px]:mx-3"
            >
              <h3 className="text-label font-medium text-ink">{t('modelText.noteTitle')}</h3>
              <p className="mt-1 text-caption text-ink-2">{t('modelText.noting')}</p>
              {note.slow && (
                <p className="mt-1.5 text-label leading-[1.8] text-ink-3">{t('feedback.slow')}</p>
              )}
            </div>
          )}

          {session.stage === 'compare' && note.blocked && (
            <div
              data-model-attempt-note-card=""
              className="mx-4 mt-3 rounded-token border border-line bg-card px-4 py-3 max-[620px]:mx-3"
            >
              <h3 className="text-label font-medium text-ink">{t('modelText.noteTitle')}</h3>
              <p className="mt-1 text-caption leading-[1.8] text-ink-2">{t('topics.blocked')}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => onCheckConnection?.()}>
                  {t('feedback.checkConnection')}
                </Button>
              </div>
            </div>
          )}

          {session.stage === 'compare' && note.failure && noteFailureCopy && (
            <div
              data-model-attempt-note-card=""
              className="mx-4 mt-3 rounded-token border border-line bg-card px-4 py-3 max-[620px]:mx-3"
            >
              <h3 className="text-label font-medium text-ink">{t('modelText.noteTitle')}</h3>
              <p className="mt-1 text-caption font-medium text-feedback">
                {noteFailureCopy.headline}
              </p>
              <p className="mt-0.5 text-caption leading-[1.8] text-ink-2">
                {noteFailureCopy.sentence}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {failureActions(note.failure.kind).map((action, index) =>
                  action === 'retry' ? (
                    <Button
                      key={action}
                      variant={index === 0 ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => void note.start()}
                    >
                      {t('modelText.noteRetry')}
                    </Button>
                  ) : (
                    <Button
                      key={action}
                      variant={index === 0 ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => onCheckConnection?.(note.failure?.kind)}
                    >
                      {t('feedback.checkConnection')}
                    </Button>
                  )
                )}
              </div>
            </div>
          )}

          {session.stage === 'compare' && note.cancelled && (
            <div
              data-model-attempt-note-card=""
              className="mx-4 mt-3 rounded-token border border-line bg-card px-4 py-3 max-[620px]:mx-3"
            >
              <h3 className="text-label font-medium text-ink">{t('modelText.noteTitle')}</h3>
              <p className="mt-1 text-caption text-ink-2">{t('feedback.cancelled')}</p>
            </div>
          )}

          {model.notesWithheld !== undefined && model.notesWithheld > 0 && (
            <p className="px-4 pb-2 text-micro leading-[1.7] text-ink-3 max-[620px]:px-3">
              {t('modelText.notesWithheld', { count: model.notesWithheld })}
            </p>
          )}
          {notesOpen && (
            <ol className="flex flex-col gap-2 px-4 pb-4 max-[620px]:px-3">
              {model.notesL1.map((entry, index) => (
                <li key={index} className="flex items-baseline gap-2.5">
                  <span className="shrink-0 text-micro tabular-nums text-ink-3">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <p {...l1} className="prose-script text-caption leading-[1.85] text-ink-2">
                    {entry}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {handle.running && (
        <div
          className="surface-overlay pointer-events-none absolute inset-0 z-50 flex items-center justify-center px-6 py-6"
          aria-busy="true"
        >
          <div className="pointer-events-auto relative z-50 w-full max-w-[360px] rounded-token border border-line-strong bg-card px-5 py-4 text-center shadow-[var(--shadow-panel)]">
            <div className="run-hairline" aria-hidden="true" />
            <p className="mt-3 text-control font-medium text-ink">{t('modelText.generating')}</p>
            {handle.slow && (
              <p className="mt-1 text-label leading-[1.8] text-ink-3">{t('feedback.slow')}</p>
            )}
            {!handle.settling && (
              <button
                ref={cancelButtonRef}
                type="button"
                className="mt-3 rounded-token border border-line-strong px-3 py-1.5 text-caption text-ink transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                onClick={() => void handle.cancel()}
              >
                {t('feedback.cancel')}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

/** The Model text tab on a free-writing document: no topic, no form, a pointer. */
export function ModelTextFreePanel({ onGoToTopics }: { onGoToTopics: () => void }): JSX.Element {
  const { t } = useTranslation()
  return (
    <section
      aria-label={t('modelText.title')}
      data-model-free=""
      className="quiet-scroll grid min-h-0 flex-1 place-items-center overflow-y-auto px-6 py-10"
    >
      <div className="w-full max-w-[440px] rounded-token border border-dashed border-line-strong bg-card px-6 py-7 text-center">
        <p className="text-control font-medium text-ink">{t('modelText.freeTitle')}</p>
        <p className="mt-2 text-[12.5px] leading-[1.8] text-ink-2">{t('modelText.freeBody')}</p>
        <div className="mt-5">
          <Button onClick={onGoToTopics}>{t('modelText.goToTopics')}</Button>
        </div>
      </div>
    </section>
  )
}
