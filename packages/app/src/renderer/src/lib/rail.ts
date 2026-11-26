/** The rail's manual preference; the shell owns it so the title-bar control can. */
export const RAIL_COLLAPSE_STORAGE_KEY = 'sema.rail.collapsed'

export interface RailPreferenceStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/**
 * A stored choice wins across restarts; without one the rail follows the
 * responsive default (collapsed below 900px). Storage access is best-effort.
 */
export function readRailCollapsed(
  storage: RailPreferenceStorage | null,
  wideViewport: boolean
): boolean {
  if (storage) {
    try {
      const stored = storage.getItem(RAIL_COLLAPSE_STORAGE_KEY)
      if (stored !== null) return stored === '1'
    } catch {
      // localStorage can be unavailable; the responsive fallback still works.
    }
  }
  return !wideViewport
}

export function hasRailCollapsePreference(storage: RailPreferenceStorage | null): boolean {
  if (!storage) return false
  try {
    return storage.getItem(RAIL_COLLAPSE_STORAGE_KEY) !== null
  } catch {
    return false
  }
}

export function persistRailCollapsed(
  storage: RailPreferenceStorage | null,
  collapsed: boolean
): void {
  if (!storage) return
  try {
    storage.setItem(RAIL_COLLAPSE_STORAGE_KEY, collapsed ? '1' : '0')
  } catch {
    // A non-persistent toggle still works for this session.
  }
}
