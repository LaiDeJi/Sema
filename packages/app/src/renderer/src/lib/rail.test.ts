import { describe, expect, it } from 'vitest'
import {
  RAIL_COLLAPSE_STORAGE_KEY,
  hasRailCollapsePreference,
  persistRailCollapsed,
  readRailCollapsed,
  type RailPreferenceStorage
} from './rail'

function storage(initial: Record<string, string> = {}): RailPreferenceStorage & {
  values: Record<string, string>
} {
  const values = { ...initial }
  return {
    values,
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value
    }
  }
}

describe('rail preference', () => {
  it('uses the responsive default without a stored choice', () => {
    expect(readRailCollapsed(storage(), true)).toBe(false)
    expect(readRailCollapsed(storage(), false)).toBe(true)
  })

  it('keeps a stored choice across viewport sizes', () => {
    expect(readRailCollapsed(storage({ [RAIL_COLLAPSE_STORAGE_KEY]: '1' }), true)).toBe(true)
    expect(readRailCollapsed(storage({ [RAIL_COLLAPSE_STORAGE_KEY]: '0' }), false)).toBe(false)
  })

  it('persists a manual toggle and ignores unavailable storage', () => {
    const values = storage()
    persistRailCollapsed(values, true)
    expect(values.values[RAIL_COLLAPSE_STORAGE_KEY]).toBe('1')
    expect(hasRailCollapsePreference(values)).toBe(true)

    expect(readRailCollapsed(null, false)).toBe(true)
    expect(hasRailCollapsePreference(null)).toBe(false)
    persistRailCollapsed(null, true)
  })
})
