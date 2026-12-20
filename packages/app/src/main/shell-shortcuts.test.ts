import { describe, expect, it } from 'vitest'
import {
  blockedShellShortcut,
  isBlockedShellShortcut,
  type ShellShortcutInput
} from './shell-shortcuts'

function input(overrides: Partial<ShellShortcutInput> = {}): ShellShortcutInput {
  return {
    type: 'keyDown',
    key: '',
    code: undefined,
    shift: false,
    control: false,
    alt: false,
    meta: false,
    ...overrides
  }
}

const platforms = ['darwin', 'win32', 'linux'] as const

describe('blocked shell shortcuts', () => {
  it.each(platforms)('blocks F5 reload and F11/F12 on %s regardless of modifiers', (platform) => {
    expect(blockedShellShortcut(input({ key: 'F5' }), platform)).toBe('reload')
    expect(blockedShellShortcut(input({ key: 'F5', shift: true }), platform)).toBe('reload')
    expect(blockedShellShortcut(input({ key: 'F5', control: true }), platform)).toBe('reload')
    expect(blockedShellShortcut(input({ key: 'F11' }), platform)).toBe('fullscreen')
    expect(blockedShellShortcut(input({ key: 'F12' }), platform)).toBe('devtools')
    expect(blockedShellShortcut(input({ key: 'F12', shift: true }), platform)).toBe('devtools')
    // The physical code alone is enough where a layout renames the key.
    expect(blockedShellShortcut(input({ code: 'F5' }), platform)).toBe('reload')
  })

  it.each(platforms)('blocks Ctrl+Cmd+F fullscreen on %s', (platform) => {
    expect(
      blockedShellShortcut(input({ key: 'f', code: 'KeyF', control: true, meta: true }), platform)
    ).toBe('fullscreen')
  })

  it.each(platforms)('blocks every devtools I chord variant on %s', (platform) => {
    const chords: Partial<ShellShortcutInput>[] = [
      { control: true, shift: true },
      { meta: true, shift: true },
      { meta: true, alt: true },
      { control: true, alt: true }
    ]
    for (const chord of chords) {
      expect(blockedShellShortcut(input({ key: 'i', code: 'KeyI', ...chord }), platform)).toBe(
        'devtools'
      )
      expect(blockedShellShortcut(input({ key: 'I', ...chord }), platform)).toBe('devtools')
    }
  })

  it('blocks Cmd+R, Cmd+Shift+R and Cmd+P on macOS', () => {
    expect(blockedShellShortcut(input({ key: 'r', code: 'KeyR', meta: true }), 'darwin')).toBe(
      'reload'
    )
    expect(
      blockedShellShortcut(input({ key: 'R', code: 'KeyR', meta: true, shift: true }), 'darwin')
    ).toBe('reload')
    expect(blockedShellShortcut(input({ key: 'p', code: 'KeyP', meta: true }), 'darwin')).toBe(
      'print'
    )
  })

  it.each(['win32', 'linux'] as const)(
    'blocks Ctrl+R, Ctrl+Shift+R and Ctrl+P on %s',
    (platform) => {
      expect(blockedShellShortcut(input({ key: 'r', code: 'KeyR', control: true }), platform)).toBe(
        'reload'
      )
      expect(
        blockedShellShortcut(
          input({ key: 'R', code: 'KeyR', control: true, shift: true }),
          platform
        )
      ).toBe('reload')
      expect(blockedShellShortcut(input({ key: 'p', code: 'KeyP', control: true }), platform)).toBe(
        'print'
      )
    }
  )

  it('blocks Cmd+0/+/-/=/numpad zoom chords on macOS', () => {
    const zoomChords: Partial<ShellShortcutInput>[] = [
      { key: '0', code: 'Digit0' },
      { key: '0', code: 'Numpad0' },
      { key: '=', code: 'Equal' },
      { key: '+', code: 'Equal', shift: true },
      { key: '+', code: 'NumpadAdd' },
      { key: '-', code: 'Minus' },
      { key: '-', code: 'NumpadSubtract' }
    ]
    for (const chord of zoomChords) {
      expect(blockedShellShortcut(input({ meta: true, ...chord }), 'darwin')).toBe('zoom')
    }
  })

  it.each(['win32', 'linux'] as const)('blocks Ctrl zoom chords on %s', (platform) => {
    expect(blockedShellShortcut(input({ key: '0', control: true }), platform)).toBe('zoom')
    expect(blockedShellShortcut(input({ key: '=', control: true }), platform)).toBe('zoom')
    expect(blockedShellShortcut(input({ key: '+', shift: true, control: true }), platform)).toBe(
      'zoom'
    )
    expect(blockedShellShortcut(input({ key: '-', control: true }), platform)).toBe('zoom')
  })

  it('classifies rawKeyDown like keyDown and exposes the boolean wrapper', () => {
    const rawF5 = input({ type: 'rawKeyDown', key: 'F5' })
    expect(blockedShellShortcut(rawF5, 'win32')).toBe('reload')
    expect(isBlockedShellShortcut(rawF5, 'win32')).toBe(true)
    expect(isBlockedShellShortcut(input({ key: 'a' }), 'win32')).toBe(false)
  })
})

describe('allowed shortcuts and text input', () => {
  it.each(platforms)('passes renderer shortcuts through untouched on %s', (platform) => {
    const chords: Partial<ShellShortcutInput>[] = [
      { key: 'Escape' },
      { key: 'j' },
      { key: 'k' },
      { key: 'J', shift: true },
      { key: 'K', shift: true },
      { key: 'Enter', meta: true },
      { key: 'Enter', control: true },
      { key: 'Tab' },
      { key: 'Tab', shift: true },
      { key: 'Enter' }
    ]
    for (const chord of chords) {
      expect(blockedShellShortcut(input(chord), platform)).toBeNull()
    }
  })

  it.each(platforms)('passes plain typing of blocked letters and symbols on %s', (platform) => {
    for (const key of ['r', 'R', 'p', 'i', 'f', 'F', '0', '+', '=', '-']) {
      expect(blockedShellShortcut(input({ key }), platform)).toBeNull()
    }
    // Shifted capitals and symbols are still typing, not shell commands.
    expect(blockedShellShortcut(input({ key: 'R', shift: true }), platform)).toBeNull()
    expect(blockedShellShortcut(input({ key: '+', shift: true }), platform)).toBeNull()
  })

  it.each(platforms)('passes Edit clipboard chords on %s', (platform) => {
    // The minimal Edit menu owns these; the classifier must never swallow them.
    for (const key of ['c', 'x', 'v', 'a', 'z']) {
      expect(blockedShellShortcut(input({ key, meta: true }), platform)).toBeNull()
      expect(blockedShellShortcut(input({ key, control: true }), platform)).toBeNull()
    }
    expect(blockedShellShortcut(input({ key: 'Z', meta: true, shift: true }), platform)).toBeNull()
    expect(
      blockedShellShortcut(input({ key: 'Z', control: true, shift: true }), platform)
    ).toBeNull()
  })

  it('treats CmdOrCtrl per platform: Ctrl+R passes on macOS, Cmd+R passes on Windows/Linux', () => {
    expect(blockedShellShortcut(input({ key: 'r', control: true }), 'darwin')).toBeNull()
    expect(blockedShellShortcut(input({ key: 'p', control: true }), 'darwin')).toBeNull()
    expect(blockedShellShortcut(input({ key: '0', control: true }), 'darwin')).toBeNull()
    expect(blockedShellShortcut(input({ key: 'r', meta: true }), 'win32')).toBeNull()
    expect(blockedShellShortcut(input({ key: 'r', meta: true }), 'linux')).toBeNull()
    expect(blockedShellShortcut(input({ key: 'p', meta: true }), 'win32')).toBeNull()
    expect(blockedShellShortcut(input({ key: '0', meta: true }), 'linux')).toBeNull()
  })

  it('passes plain find chords and single-modifier F chords', () => {
    // Cmd/Ctrl+F alone is not in the blocked list (only Ctrl+Cmd+F is).
    expect(blockedShellShortcut(input({ key: 'f', meta: true }), 'darwin')).toBeNull()
    expect(blockedShellShortcut(input({ key: 'f', control: true }), 'win32')).toBeNull()
    // A lone I with one modifier is typing-adjacent input, not devtools.
    expect(blockedShellShortcut(input({ key: 'i', shift: true }), 'darwin')).toBeNull()
    expect(blockedShellShortcut(input({ key: 'i', meta: true }), 'darwin')).toBeNull()
    expect(blockedShellShortcut(input({ key: 'i', control: true }), 'win32')).toBeNull()
  })

  it('respects the layout-produced character over the physical code', () => {
    // Dvorak: Cmd+, sits at the physical KeyR position; AZERTY: Cmd+à at Digit0.
    // Neither is the QWERTY chord, so both pass through as ordinary input.
    expect(blockedShellShortcut(input({ key: ',', code: 'KeyR', meta: true }), 'darwin')).toBeNull()
    expect(
      blockedShellShortcut(input({ key: 'à', code: 'Digit0', control: true }), 'win32')
    ).toBeNull()
    expect(
      blockedShellShortcut(input({ key: 'à', code: 'Digit0', meta: true }), 'darwin')
    ).toBeNull()
  })

  it('falls back to the physical code only when the key has no character name', () => {
    expect(
      blockedShellShortcut(input({ key: 'Unidentified', code: 'KeyR', control: true }), 'win32')
    ).toBe('reload')
    expect(blockedShellShortcut(input({ key: '', code: 'NumpadAdd', meta: true }), 'darwin')).toBe(
      'zoom'
    )
  })

  it('passes keyUp and char events, even for blocked chords', () => {
    expect(blockedShellShortcut(input({ type: 'keyUp', key: 'F5' }), 'win32')).toBeNull()
    expect(
      blockedShellShortcut(input({ type: 'keyUp', key: 'r', control: true }), 'win32')
    ).toBeNull()
    expect(
      blockedShellShortcut(input({ type: 'char', key: 'r', control: true }), 'win32')
    ).toBeNull()
  })
})
