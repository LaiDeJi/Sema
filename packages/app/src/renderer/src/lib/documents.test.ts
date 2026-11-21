import { describe, expect, it } from 'vitest'
import { documentGate } from './documents'

describe('document gate', () => {
  it('blocks below the target and reports the remaining units', () => {
    expect(documentGate(100, 43)).toEqual({
      target: 100,
      current: 43,
      remaining: 57,
      met: false
    })
  })

  it('enables exactly at the target and above it, never reporting negative remaining', () => {
    expect(documentGate(100, 100)).toEqual({
      target: 100,
      current: 100,
      remaining: 0,
      met: true
    })
    expect(documentGate(100, 112)).toEqual({
      target: 100,
      current: 112,
      remaining: 0,
      met: true
    })
  })

  it('blocks an empty draft at its target', () => {
    expect(documentGate(250, 0).remaining).toBe(250)
    expect(documentGate(250, 0).met).toBe(false)
  })
})
