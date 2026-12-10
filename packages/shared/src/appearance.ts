import { z } from 'zod'

/**
 * The app-wide Appearance choice (ADR-0008): `system` follows the OS scheme,
 * `light` is Paper, `night` is the dark Paper variant. One preference covers
 * every profile; it is stored on the app-level profiles record, where a
 * missing key means `system` so records written before Appearance existed
 * parse unchanged.
 */
export const AppearanceSchema = z.enum(['system', 'light', 'night'])
export type Appearance = z.infer<typeof AppearanceSchema>

export const DEFAULT_APPEARANCE: Appearance = 'system'

/** The Paper variant actually painted once the choice meets the OS scheme. */
export type AppearanceScheme = 'light' | 'night'

export function resolveAppearance(appearance: Appearance, systemDark: boolean): AppearanceScheme {
  if (appearance === 'night') return 'night'
  if (appearance === 'light') return 'light'
  return systemDark ? 'night' : 'light'
}

/**
 * Native window chrome for a choice (ADR-0008): Electron's `themeSource`
 * values are `system` / `light` / `dark`, and the background is the desk
 * token of the resolved scheme (`--surface-desk` in styles.css) so the first
 * frame already paints the right ground. Main owns applying this; the
 * renderer resolves the same choice through `resolveAppearance`.
 */
export interface AppearanceChrome {
  themeSource: 'system' | 'light' | 'dark'
  scheme: AppearanceScheme
  backgroundColor: string
}

export function appearanceChrome(appearance: Appearance, systemDark: boolean): AppearanceChrome {
  const scheme = resolveAppearance(appearance, systemDark)
  return {
    themeSource: appearance === 'night' ? 'dark' : appearance,
    scheme,
    backgroundColor: scheme === 'night' ? '#161719' : '#f7f9f4'
  }
}
