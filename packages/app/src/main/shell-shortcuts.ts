/**
 * Shell-level shortcut policy for the Electron window, kept free of Electron
 * imports so it can be unit-tested as pure logic (like `runs/activity.ts`);
 * `main/index.ts` wires it to `webContents.on('before-input-event')`.
 *
 * Sema defines no browser commands of its own: no reload, devtools, zoom,
 * fullscreen, or print. Those Chromium shell chords must be swallowed in
 * main so they can never fire, in every environment. Everything else passes
 * through untouched — renderer shortcuts (Escape, j/k, Cmd/Ctrl+Enter, Tab)
 * and ordinary text input (including the Edit-menu clipboard chords) keep
 * working exactly as before.
 */

export type BlockedShellShortcut = 'reload' | 'devtools' | 'zoom' | 'fullscreen' | 'print'

/**
 * The subset of Electron's `Input` the policy reads. Structurally compatible
 * with Electron's type, so main can pass the `before-input-event` payload
 * straight through.
 */
export interface ShellShortcutInput {
  /** `keyDown`/`rawKeyDown` act; anything else (e.g. `keyUp`) passes. */
  type?: string
  /** Equivalent to `KeyboardEvent.key` (`r`, `R`, `F5`, `+`, …). */
  key: string
  /** Equivalent to `KeyboardEvent.code` (`KeyR`, `F5`, `Equal`, …). */
  code?: string
  shift: boolean
  control: boolean
  alt: boolean
  meta: boolean
}

function isKeyDown(input: ShellShortcutInput): boolean {
  return input.type === undefined || input.type === 'keyDown' || input.type === 'rawKeyDown'
}

/** CmdOrCtrl: Command on macOS, Control elsewhere (`process.platform`). */
function primaryModifier(input: ShellShortcutInput, platform: NodeJS.Platform): boolean {
  return platform === 'darwin' ? input.meta : input.control
}

/**
 * Letter match by produced character first, so a non-QWERTY layout's chord
 * (Dvorak Cmd+, at the physical `KeyR` position) is not mistaken for the
 * QWERTY letter. The physical code is only a fallback when the key has no
 * single-character name (`Unidentified`, empty).
 */
function matchesLetter(input: ShellShortcutInput, letter: string, code: string): boolean {
  if (input.key.length === 1) return input.key.toLowerCase() === letter
  return input.code === code
}

function matchesAnyKey(
  input: ShellShortcutInput,
  keys: readonly string[],
  codes: readonly string[]
): boolean {
  if (input.key.length === 1) return keys.includes(input.key)
  return codes.includes(input.code ?? '')
}

/** Function keys are shell commands on every platform, modifiers or not. */
const functionKeyShortcut: Readonly<Record<string, BlockedShellShortcut>> = {
  F5: 'reload',
  F11: 'fullscreen',
  F12: 'devtools'
}

/** Zoom keys and their physical codes (reset, in — `=`/`+`/numpad, out). */
const zoomKeys: readonly string[] = ['0', '+', '=', '-']
const zoomCodes: readonly string[] = [
  'Digit0',
  'Numpad0',
  'Equal',
  'NumpadAdd',
  'Minus',
  'NumpadSubtract'
]

/**
 * Classifies an input as one of the blocked shell chords, or returns `null`
 * when the input must pass through to the renderer/menu handling untouched.
 */
export function blockedShellShortcut(
  input: ShellShortcutInput,
  platform: NodeJS.Platform
): BlockedShellShortcut | null {
  if (!isKeyDown(input)) return null

  // With or without modifiers (Shift+F5 and Ctrl+F5 are force-reload variants).
  const functionKey =
    functionKeyShortcut[input.key.toUpperCase()] ?? functionKeyShortcut[input.code ?? '']
  if (functionKey) return functionKey

  // macOS fullscreen toggle chord.
  if (input.control && input.meta && matchesLetter(input, 'f', 'KeyF')) return 'fullscreen'

  // DevTools: CmdOrCtrl+Shift+I plus the Cmd+Option+I / Ctrl+Shift+I variants.
  // Neither wider combo is a Sema shortcut, so accept either modifier pair on
  // any platform instead of trying to enumerate the platform spellings.
  if (
    matchesLetter(input, 'i', 'KeyI') &&
    (input.control || input.meta) &&
    (input.shift || input.alt)
  ) {
    return 'devtools'
  }

  if (!primaryModifier(input, platform)) return null

  // Reload (CmdOrCtrl+R, including the Shift force-reload chord) and print.
  if (matchesLetter(input, 'r', 'KeyR')) return 'reload'
  if (matchesLetter(input, 'p', 'KeyP')) return 'print'

  // Zoom: reset (0), in (+/=, numpad add), out (-, numpad subtract). Shift is
  // part of the '+' spelling on most layouts, so it is not consulted here.
  if (matchesAnyKey(input, zoomKeys, zoomCodes)) return 'zoom'

  return null
}

/** True when main must `preventDefault()` this input instead of passing it on. */
export function isBlockedShellShortcut(
  input: ShellShortcutInput,
  platform: NodeJS.Platform
): boolean {
  return blockedShellShortcut(input, platform) !== null
}
