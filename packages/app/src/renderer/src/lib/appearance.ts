import { resolveAppearance, type Appearance } from '@sema/shared'

/** Paints the resolved Paper variant on `<html>` (ADR-0008). */
export function applyAppearanceScheme(appearance: Appearance, systemDark: boolean): void {
  document.documentElement.dataset.appearanceScheme = resolveAppearance(appearance, systemDark)
}
