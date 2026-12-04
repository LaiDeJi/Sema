import StarterKit from '@tiptap/starter-kit'
import { EditorContent, Extension, useEditor } from '@tiptap/react'
import {
  SCENARIOS,
  normalizeTipTapHardBreaks,
  proseAttributes,
  type Document,
  type ProfileSettings,
  type TipTapDocument
} from '@sema/shared'
import { useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { unitLabel } from '../../lib/documents'
import { isImeCommitEnter } from '../../lib/editor-ime'
import { pastedHtmlToParagraphs } from '../../lib/editor-paste'
import { copyLanguageFor } from '../../lib/languages'
import { TopicBrief } from './topic-brief'

/**
 * Enter is the one way to start the next writing block. Shift+Enter means the
 * same thing, and Mod+Enter never inserts a hidden line break; the HardBreak
 * extension is disabled below, so Enter and Shift+Enter stay ordinary
 * paragraph actions.
 */
const ParagraphEnter = Extension.create({
  name: 'paragraphEnter',
  addKeyboardShortcuts() {
    return {
      'Shift-Enter': () => this.editor.commands.splitBlock(),
      'Mod-Enter': () => {
        const { $from } = this.editor.state.selection
        // Keep the base keymap's code-block exit, but consume it everywhere
        // else instead of falling back to a browser line break.
        if ($from.parent.type.spec.code) return false
        return true
      }
    }
  }
})

export interface EditorPaneProps {
  document: Document
  profile: ProfileSettings
  /** One-shot caret request from creation, Back to writing, or rail navigation. */
  focusToken?: number
  /** False until the destination knows the editor is the visible surface. */
  focusReady?: boolean
  onFocusConsumed?: () => void
  /** #26: the 题目 block starts open only for a document created just now. */
  topicExpanded?: boolean
  /** While a feedback run streams: selection and copy still work, typing does not. */
  readOnly?: boolean
  onChange: (working: TipTapDocument) => void
}

/**
 * The live working draft. TipTap carries only the user's own text: no marks,
 * no example opening, no version snapshot. The shell can unmount this pane at
 * any time, so every update is handed to the session for autosave.
 */
export function EditorPane({
  document,
  profile,
  focusToken = 0,
  focusReady = false,
  onFocusConsumed,
  topicExpanded = false,
  readOnly = false,
  onChange
}: EditorPaneProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const compositionEndedAt = useRef<number | null>(null)
  const attributes = proseAttributes(profile.targetLanguage)
  const copy = copyLanguageFor(i18n.language)
  const labelLanguage = copy === 'zh-CN' ? 'zh' : 'en'
  const scenario = document.meta.scenarioId
    ? SCENARIOS.find((entry) => entry.id === document.meta.scenarioId)
    : undefined
  const scenarioLabel = scenario
    ? scenario.label[labelLanguage]
    : (document.meta.topic?.scenarioLabel ?? null)

  const editor = useEditor({
    // No hard-break node exists in the schema, so pasted <br> or a stale
    // document can never recreate the old line-break model.
    extensions: [StarterKit.configure({ hardBreak: false }), ParagraphEnter],
    content: normalizeTipTapHardBreaks(document.working),
    editable: !readOnly,
    editorProps: {
      transformPastedHTML: (html) => pastedHtmlToParagraphs(html),
      attributes: {
        class: 'doc-prose',
        'aria-label': t('editor.label'),
        'aria-multiline': 'true',
        ...(readOnly ? { 'aria-readonly': 'true' } : {})
      },
      handleDOMEvents: {
        compositionstart: () => {
          compositionEndedAt.current = null
          return false
        },
        compositionend: () => {
          compositionEndedAt.current = Date.now()
          return false
        },
        blur: () => {
          compositionEndedAt.current = null
          return false
        }
      },
      handleKeyDown: (_view, event) => {
        const endedAt = compositionEndedAt.current
        compositionEndedAt.current = null
        return isImeCommitEnter(event, endedAt, Date.now())
      }
    },
    onUpdate: ({ editor: instance }) => {
      // TipTap's JSONContent has `type?: string`; a live editor always returns
      // the `doc` root, which is the shape the document contract stores.
      onChange(instance.getJSON() as TipTapDocument)
    }
  })

  useEffect(() => {
    // TipTap's setEditable emits a synthetic update by default, which would
    // autosave identical prose on mount and readOnly toggles; false suppresses it.
    editor?.setEditable(!readOnly, false)
  }, [editor, readOnly])

  useEffect(() => {
    if (!editor || !focusReady || focusToken === 0) return
    editor.commands.focus('end')
    onFocusConsumed?.()
  }, [editor, focusReady, focusToken, onFocusConsumed])

  return (
    <section
      aria-label={t('editor.label')}
      className="quiet-scroll min-w-0 flex-1 overflow-y-auto overscroll-contain"
    >
      <div className="mx-auto w-full max-w-[680px] px-11 pb-[110px] pt-[52px] max-[760px]:px-[22px] max-[760px]:pt-8">
        <p className="mb-3.5 text-label tracking-[0.02em] text-ink-3">
          <span>
            {document.meta.kind === 'practice' ? t('doc.practice') : t('doc.free')}
            {scenarioLabel ? ` · ${scenarioLabel}` : ''}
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
        </p>

        {document.meta.topic && (
          <TopicBrief
            topic={document.meta.topic}
            targetLanguage={profile.targetLanguage}
            l1={profile.l1}
            defaultOpen={topicExpanded}
          />
        )}

        <h1
          {...attributes}
          className="prose-script mb-[22px] text-[30px] font-medium tracking-[-0.005em] text-balance max-[760px]:text-[24px]"
        >
          {document.meta.title}
        </h1>

        <div {...attributes} className="prose-doc doc-editor">
          <EditorContent editor={editor} />
        </div>
      </div>
    </section>
  )
}
