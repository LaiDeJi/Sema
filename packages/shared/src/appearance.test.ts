import { describe, expect, it } from 'vitest'
import {
  AppearanceSchema,
  DEFAULT_APPEARANCE,
  appearanceChrome,
  resolveAppearance
} from './appearance'

describe('Appearance', () => {
  it('accepts System, Light, and Night', () => {
    expect(AppearanceSchema.parse('system')).toBe('system')
    expect(AppearanceSchema.parse('light')).toBe('light')
    expect(AppearanceSchema.parse('night')).toBe('night')
  })

  it('rejects values outside the Appearance choice', () => {
    expect(AppearanceSchema.safeParse('dark').success).toBe(false)
    expect(AppearanceSchema.safeParse('paper').success).toBe(false)
    expect(AppearanceSchema.safeParse('').success).toBe(false)
    expect(AppearanceSchema.safeParse(undefined).success).toBe(false)
  })

  it('defaults to System so a record written before Appearance existed follows the OS', () => {
    expect(DEFAULT_APPEARANCE).toBe('system')
  })

  it('resolves System from the OS scheme and keeps a manual choice', () => {
    expect(resolveAppearance('system', true)).toBe('night')
    expect(resolveAppearance('system', false)).toBe('light')
    expect(resolveAppearance('light', true)).toBe('light')
    expect(resolveAppearance('night', false)).toBe('night')
  })

  it('maps each choice to the native theme source and window ground', () => {
    expect(appearanceChrome('system', true)).toEqual({
      themeSource: 'system',
      scheme: 'night',
      backgroundColor: '#161719'
    })
    expect(appearanceChrome('system', false)).toEqual({
      themeSource: 'system',
      scheme: 'light',
      backgroundColor: '#f7f9f4'
    })
    expect(appearanceChrome('light', true)).toEqual({
      themeSource: 'light',
      scheme: 'light',
      backgroundColor: '#f7f9f4'
    })
    expect(appearanceChrome('night', false)).toEqual({
      themeSource: 'dark',
      scheme: 'night',
      backgroundColor: '#161719'
    })
  })
})
