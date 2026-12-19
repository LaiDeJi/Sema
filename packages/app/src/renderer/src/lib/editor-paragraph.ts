import { extractTextFromTipTap, type TipTapDocument } from '@sema/shared'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { history, redo, undo } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PmNode } from '@tiptap/pm/model'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Extension, type Extensions } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useRef } from 'react'
import { isImeCommitEnter } from './editor-ime'

/**
 * Enter is the one way to start the next writing block. Shift+Enter means the
 * same thing, and Mod+Enter never inserts a hidden line break; the HardBreak
 * extension is disabled below, so Enter and Shift+Enter stay ordinary
 * paragraph actions.
 */
export const ParagraphEnter = Extension.create({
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

/** The prose extension set shared by the live draft editor. */
export function paragraphEditorExtensions(): Extension[] {
  return [StarterKit.configure({ hardBreak: false }), ParagraphEnter]
}

/** Undo/redo history for the paragraph-only attempt editor, mirroring StarterKit's UndoRedo. */
const AttemptHistory = Extension.create({
  name: 'attemptHistory',
  addCommands() {
    return {
      undo:
        () =>
        ({ state, dispatch }) =>
          undo(state, dispatch),
      redo:
        () =>
        ({ state, dispatch }) =>
          redo(state, dispatch)
    }
  },
  addProseMirrorPlugins() {
    return [history({ depth: 100, newGroupDelay: 500 })]
  },
  addKeyboardShortcuts() {
    return {
      'Mod-z': () => this.editor.commands.undo(),
      'Shift-Mod-z': () => this.editor.commands.redo(),
      'Mod-y': () => this.editor.commands.redo()
    }
  }
})

/**
 * The genuinely paragraph-only extension set for the 自己写一遍 attempt editor:
 * document, paragraph, and text nodes plus history and the Enter keymap — no
 * marks, lists, headings, or other blocks, so only plain paragraph prose can
 * exist there and formatting can never enter or fail to round-trip. The main
 * draft editor keeps paragraphEditorExtensions above, unchanged.
 */
export function attemptEditorExtensions(): Extensions {
  return [Document, Paragraph, Text, AttemptHistory, ParagraphEnter]
}

/**
 * Chromium can emit compositionend before the Enter keydown that commits an
 * IME candidate. Both prose editors close that gap with the same handlers.
 */
export function useImeCommitEditorProps() {
  const compositionEndedAt = useRef<number | null>(null)
  return {
    handleDOMEvents: {
      compositionstart: (): boolean => {
        compositionEndedAt.current = null
        return false
      },
      compositionend: (): boolean => {
        compositionEndedAt.current = Date.now()
        return false
      },
      blur: (): boolean => {
        compositionEndedAt.current = null
        return false
      }
    },
    handleKeyDown: (_view: unknown, event: KeyboardEvent): boolean => {
      const endedAt = compositionEndedAt.current
      compositionEndedAt.current = null
      return isImeCommitEnter(event, endedAt, Date.now())
    }
  }
}

function plainTextLength(doc: PmNode): number {
  return extractTextFromTipTap(doc.toJSON() as TipTapDocument).length
}

/**
 * Largest prefix (in code points) whose plain-text length does not decrease
 * as the prefix grows; fitting is monotonic, so binary search is exact.
 */
function largestFittingPrefix(total: number, fits: (prefixLength: number) => boolean): number {
  let low = 0
  let high = total
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2)
    if (fits(mid)) low = mid
    else high = mid - 1
  }
  return low
}

/**
 * Caps the plain attempt text at `maxChars`, counting each paragraph break as
 * the newline it serializes to. Typing and paste truncate to the remaining
 * budget — like a textarea's maxLength, including selection replacement —
 * instead of rejecting the whole input. The transaction filter is only the
 * backstop for paths those hooks do not cover (programmatic commands, drops,
 * undo): an over-cap growth there is rejected, while a shrink of an over-cap
 * legacy value stays possible, matching a textarea's maxLength.
 */
export function maxTextLengthExtension(maxChars: number): Extension {
  return Extension.create({
    name: 'maxTextLength',
    addProseMirrorPlugins() {
      return [
        new Plugin({
          props: {
            handleTextInput(view, from, to, text) {
              const points = Array.from(text)
              const fitsPrefix = (count: number): boolean => {
                const inserted =
                  count === 0 ? [] : [view.state.schema.text(points.slice(0, count).join(''))]
                const scratch = view.state.tr.replaceWith(from, to, inserted)
                return plainTextLength(scratch.doc) <= maxChars
              }
              if (fitsPrefix(points.length)) return false
              const count = largestFittingPrefix(points.length, fitsPrefix)
              // No budget: swallow the keystroke whole, selection included,
              // exactly as a textarea at maxLength ignores the character.
              if (count === 0) return true
              const insertedText = points.slice(0, count).join('')
              const tr = view.state.tr.replaceWith(from, to, view.state.schema.text(insertedText))
              tr.setSelection(TextSelection.create(tr.doc, from + insertedText.length))
              view.dispatch(tr)
              return true
            },
            handlePaste(view, _event, slice) {
              const { state } = view
              const { from, to } = state.selection
              const schema = state.schema
              const blocky = slice.content.content.some((node) => node.isBlock)
              const plain = slice.content.textBetween(0, slice.content.size, '\n', '\n')
              const points = Array.from(plain)
              const paragraphNode = schema.nodes.paragraph
              // A truncated prefix ending on a paragraph break has no text
              // after that break. Trimming the trailing break(s) here keeps
              // fitting and insertion on the same slice: untrimmed, the
              // break looks free (extractText strips trailing newlines)
              // while still inserting a visible trailing empty paragraph.
              const trimmedPrefix = (count: number): string =>
                points.slice(0, count).join('').replace(/\n+$/u, '')
              const buildSlice = (count: number): Slice => {
                const prefix = trimmedPrefix(count)
                if (prefix.length === 0) return new Slice(Fragment.empty, 0, 0)
                const fragment = blocky
                  ? Fragment.fromArray(
                      prefix
                        .split('\n')
                        .map((line) =>
                          line.length > 0 && paragraphNode
                            ? paragraphNode.create(null, schema.text(line))
                            : (paragraphNode?.create(null) ?? schema.text(line))
                        )
                    )
                  : Fragment.from(schema.text(prefix))
                return new Slice(fragment, slice.openStart, slice.openEnd)
              }
              const fitsPrefix = (count: number): boolean => {
                const scratch =
                  count === 0
                    ? state.tr.replaceWith(from, to, [])
                    : state.tr.replace(from, to, buildSlice(count))
                return plainTextLength(scratch.doc) <= maxChars
              }
              if (fitsPrefix(points.length)) return false
              const count = largestFittingPrefix(points.length, fitsPrefix)
              // Only paragraph breaks fit: nothing visible to insert, so
              // swallow the paste whole, as for a zero budget above.
              if (count === 0 || trimmedPrefix(count).length === 0) return true
              const truncated = buildSlice(count)
              const tr = state.tr.replace(from, to, truncated)
              const insertedSize = truncated.content.size - truncated.openStart - truncated.openEnd
              const caret = Math.min(from + insertedSize, tr.doc.content.size - 1)
              tr.setSelection(TextSelection.create(tr.doc, Math.max(caret, from)))
              view.dispatch(tr)
              return true
            }
          },
          filterTransaction(transaction, state) {
            if (!transaction.docChanged) return true
            if (plainTextLength(transaction.doc) <= maxChars) return true
            return plainTextLength(transaction.doc) <= plainTextLength(state.doc)
          }
        })
      ]
    }
  })
}
