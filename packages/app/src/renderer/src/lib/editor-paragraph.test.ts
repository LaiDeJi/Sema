// @vitest-environment happy-dom
import type { TipTapDocument } from '@sema/shared'
import { Fragment, Slice } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { renderHook } from '@testing-library/react'
import { Editor } from '@tiptap/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attemptToDocument, documentToAttempt } from './attempt-prose'
import {
  attemptEditorExtensions,
  maxTextLengthExtension,
  useImeCommitEditorProps
} from './editor-paragraph'

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.restoreAllMocks()
})

function createEditor(content: string, maxChars?: number): Editor {
  const editor = new Editor({
    extensions: [
      ...attemptEditorExtensions(),
      ...(maxChars === undefined ? [] : [maxTextLengthExtension(maxChars)])
    ],
    content: attemptToDocument(content)
  })
  editors.push(editor)
  return editor
}

function attemptText(editor: Editor): string {
  return documentToAttempt(editor.getJSON() as TipTapDocument)
}

/** The view surface the cap hooks use: current state plus a real dispatch. */
function stubView(editor: Editor): EditorView {
  return {
    state: editor.state,
    dispatch: (transaction: Parameters<EditorView['dispatch']>[0]) =>
      editor.view.dispatch(transaction)
  } as unknown as EditorView
}

function capPlugin(editor: Editor) {
  const plugin = editor.state.plugins.find(
    (entry) => entry.spec.props?.handleTextInput || entry.spec.props?.handlePaste
  )
  if (!plugin) throw new Error('cap plugin not found')
  return plugin
}

function typeText(editor: Editor, from: number, to: number, text: string): boolean | void {
  const plugin = capPlugin(editor)
  return plugin.spec.props!.handleTextInput!.call(
    plugin,
    stubView(editor),
    from,
    to,
    text,
    () => editor.state.tr
  )
}

function pasteSlice(editor: Editor, slice: Slice): boolean | void {
  const plugin = capPlugin(editor)
  return plugin.spec.props!.handlePaste!.call(plugin, stubView(editor), {} as ClipboardEvent, slice)
}

function pasteParagraphs(editor: Editor, lines: string[]): Slice {
  const { schema } = editor.state
  return new Slice(
    Fragment.fromArray(
      lines.map((line) =>
        line.length > 0
          ? schema.nodes.paragraph!.create(null, schema.text(line))
          : schema.nodes.paragraph!.create(null)
      )
    ),
    1,
    1
  )
}

describe('attempt prose paragraphs', () => {
  it('collapses blank lines to paragraph breaks, matching the exemplar rendering', () => {
    expect(attemptToDocument('')).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph' }]
    })
    expect(attemptToDocument('First\n\nSecond')).toEqual({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'First' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Second' }] }
      ]
    })
    // A blank line is a separator, not a paragraph, so it serializes back as
    // the single newline joining the two paragraphs.
    expect(documentToAttempt(attemptToDocument('First\n\nSecond'))).toBe('First\nSecond')
    expect(documentToAttempt(attemptToDocument('First\nSecond'))).toBe('First\nSecond')
    // Whitespace-only lines are blank too; lines with content keep their spaces.
    expect(documentToAttempt(attemptToDocument('First\n   \nSecond'))).toBe('First\nSecond')
    expect(documentToAttempt(attemptToDocument(' First \nSecond'))).toBe(' First \nSecond')
  })

  it('drops leading and trailing blank lines instead of keeping empty paragraphs', () => {
    expect(attemptToDocument('First\n')).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }]
    })
    expect(attemptToDocument('\n\nFirst\n\n')).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }]
    })
    expect(documentToAttempt(attemptToDocument('First\n\n'))).toBe('First')
    // A whitespace-only attempt still starts with one empty paragraph and
    // serializes back to the empty string.
    expect(attemptToDocument('  \n\n ')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
    expect(documentToAttempt(attemptToDocument('  \n\n '))).toBe('')
    // A trailing empty paragraph created by editing serializes with no
    // trailing newline.
    expect(
      documentToAttempt({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'First' }] },
          { type: 'paragraph' }
        ]
      })
    ).toBe('First')
  })

  it('gives the attempt editor a paragraph-only schema with no marks', () => {
    const editor = createEditor('hello')

    expect(Object.keys(editor.state.schema.nodes).sort()).toEqual(['doc', 'paragraph', 'text'])
    expect(Object.keys(editor.state.schema.marks)).toEqual([])
  })

  it('splits paragraphs and undoes/redoes with the paragraph-only extension set', () => {
    const editor = createEditor('abcde')
    editor.commands.setTextSelection(3)
    expect(editor.commands.splitBlock()).toBe(true)
    expect(attemptText(editor)).toBe('ab\ncde')

    editor.commands.insertContentAt(editor.state.doc.content.size - 1, '!')
    expect(attemptText(editor)).toBe('ab\ncde!')
    expect(editor.commands.undo()).toBe(true)
    expect(attemptText(editor)).toBe('ab\ncde')
    expect(editor.commands.redo()).toBe(true)
    expect(attemptText(editor)).toBe('ab\ncde!')
  })

  it('truncates typed input to the remaining budget instead of rejecting it', () => {
    const editor = createEditor('abcde', 8)

    // Five chars in, three of budget left: only XYZ of the typed XYZW lands.
    expect(typeText(editor, 6, 6, 'XYZW')).toBe(true)
    expect(attemptText(editor)).toBe('abcdeXYZ')

    // At the cap the next keystroke is swallowed whole.
    expect(typeText(editor, 9, 9, 'q')).toBe(true)
    expect(attemptText(editor)).toBe('abcdeXYZ')
  })

  it('leaves typed input that fits to the default handling', () => {
    const editor = createEditor('abc', 8)

    expect(typeText(editor, 4, 4, 'de')).toBe(false)
    expect(attemptText(editor)).toBe('abc')
  })

  it('truncates selection replacement to the budget freed by the selection', () => {
    const editor = createEditor('abcde', 8)
    editor.commands.setTextSelection({ from: 1, to: 6 })

    expect(typeText(editor, 1, 6, 'XYZW12345')).toBe(true)
    expect(attemptText(editor)).toBe('XYZW1234')
    expect(attemptText(editor)).toHaveLength(8)
  })

  it('truncates pasted paragraphs to the remaining budget, counting paragraph breaks', () => {
    const editor = createEditor('abcde', 9)
    editor.commands.setTextSelection(6)

    // Budget is four chars including the break: XY, a newline, Z — not W.
    expect(pasteSlice(editor, pasteParagraphs(editor, ['XY', 'ZW']))).toBe(true)
    expect(attemptText(editor)).toBe('abcdeXY\nZ')
    expect(attemptText(editor)).toHaveLength(9)
  })

  it('does not insert a trailing empty paragraph when the paste budget lands on a paragraph break', () => {
    const editor = createEditor('abcde', 7)
    editor.commands.setTextSelection(6)

    // Budget is two chars: XY fits exactly and the next pasted character is
    // the paragraph break. That break has no following text in the truncated
    // paste, so it must not become a visible trailing empty paragraph (and
    // the caret stays after XY, not inside a new empty paragraph).
    expect(pasteSlice(editor, pasteParagraphs(editor, ['XY', 'ZW']))).toBe(true)
    expect(attemptText(editor)).toBe('abcdeXY')
    expect(editor.getJSON()).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'abcdeXY' }] }]
    })
    expect(editor.state.selection.from).toBe(8)

    // Same boundary with several trailing breaks in the paste prefix.
    const multiBreak = createEditor('abcde', 7)
    multiBreak.commands.setTextSelection(6)
    expect(pasteSlice(multiBreak, pasteParagraphs(multiBreak, ['XY', '', 'ZW']))).toBe(true)
    expect(multiBreak.getJSON()).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'abcdeXY' }] }]
    })
  })

  it('rejects programmatic over-cap growth but allows shrinking', () => {
    const editor = createEditor('abcde', 5)
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, 'x')
    expect(attemptText(editor)).toBe('abcde')

    editor.commands.deleteRange({ from: 2, to: 5 })
    expect(attemptText(editor)).toBe('ae')
  })
})

describe('IME commit Enter guard', () => {
  it('swallows the Enter that commits an IME candidate, only inside the window', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const { result } = renderHook(() => useImeCommitEditorProps())
    const props = result.current
    const enter = (overrides: Partial<KeyboardEvent> = {}): KeyboardEvent =>
      ({ key: 'Enter', ...overrides }) as KeyboardEvent

    props.handleDOMEvents.compositionstart()
    now.mockReturnValue(1000)
    props.handleDOMEvents.compositionend()
    now.mockReturnValue(1010)
    expect(props.handleKeyDown(null, enter())).toBe(true)

    // After one commit the guard clears: a later Enter is an ordinary Enter.
    now.mockReturnValue(1010)
    expect(props.handleKeyDown(null, enter())).toBe(false)
    expect(props.handleKeyDown(null, enter({ isComposing: true }))).toBe(true)
    expect(props.handleKeyDown(null, enter({ keyCode: 229 }))).toBe(true)
    expect(props.handleKeyDown(null, { key: 'a' } as KeyboardEvent)).toBe(false)

    // A composition still open at the deadline does not guard a late Enter.
    now.mockReturnValue(1000)
    props.handleDOMEvents.compositionend()
    now.mockReturnValue(1200)
    expect(props.handleKeyDown(null, enter())).toBe(false)

    // Blur clears a pending guard.
    now.mockReturnValue(2000)
    props.handleDOMEvents.compositionend()
    props.handleDOMEvents.blur()
    now.mockReturnValue(2010)
    expect(props.handleKeyDown(null, enter())).toBe(false)
  })
})
