import { BrowserWindow, nativeTheme } from 'electron'
import {
  DEFAULT_APPEARANCE,
  appearanceChrome,
  type Appearance,
  type AppearanceChrome
} from '@sema/shared'

let current: Appearance = DEFAULT_APPEARANCE

/**
 * Applies an Appearance choice to native chrome (ADR-0008): the theme source
 * so traffic lights and OS surfaces follow a forced choice, and each window's
 * background so the first frame paints the resolved desk token, never a flash
 * of the other scheme. The renderer resolves the same choice for CSS tokens.
 */
export function applyAppearance(appearance: Appearance): AppearanceChrome {
  current = appearance
  // Theme source first (mirrors appearanceChrome in shared): shouldUseDarkColors
  // must already reflect it when the chrome is computed, or switching a forced
  // choice back to System would resolve against the previous scheme until the
  // async `updated` event repainted the window background.
  nativeTheme.themeSource = appearance === 'night' ? 'dark' : appearance
  const chrome = appearanceChrome(appearance, nativeTheme.shouldUseDarkColors)
  for (const win of BrowserWindow.getAllWindows()) {
    win.setBackgroundColor(chrome.backgroundColor)
  }
  return chrome
}

/** Chrome for the current choice, recomputed against the live OS scheme. */
export function currentChrome(): AppearanceChrome {
  return appearanceChrome(current, nativeTheme.shouldUseDarkColors)
}

// An OS flip while System is chosen changes the resolved ground; repaint the
// windows so the native edge never disagrees with the CSS scheme.
nativeTheme.on('updated', () => {
  applyAppearance(current)
})
