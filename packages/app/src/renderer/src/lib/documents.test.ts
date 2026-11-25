import { describe, expect, it } from 'vitest'
import { documentGate, unitLabelKey } from './documents'

describe('document gate', () => {
  it('blocks below the minimum and reports the remaining units', () => {
    expect(documentGate(100, 43)).toEqual({
      minimum: 100,
      current: 43,
      remaining: 57,
      met: false
    })
  })

  it('enables exactly at the minimum and above it, never reporting negative remaining', () => {
    expect(documentGate(100, 100)).toEqual({
      minimum: 100,
      current: 100,
      remaining: 0,
      met: true
    })
    expect(documentGate(100, 112)).toEqual({
      minimum: 100,
      current: 112,
      remaining: 0,
      met: true
    })
  })

  it('blocks an empty draft at its minimum', () => {
    expect(documentGate(250, 0).remaining).toBe(250)
    expect(documentGate(250, 0).met).toBe(false)
  })
})

describe('unit labels', () => {
  it('uses 자 for Korean character counts and 字 elsewhere', () => {
    expect(unitLabelKey('ko', 'character')).toBe('doc.unit.characterKo')
    expect(unitLabelKey('zh-Hans', 'character')).toBe('doc.unit.character')
    expect(unitLabelKey('ja', 'character')).toBe('doc.unit.character')
    expect(unitLabelKey('en', 'word')).toBe('doc.unit.word')
  })
})
