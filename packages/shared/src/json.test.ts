import { describe, expect, it } from 'vitest'
import { stableJson } from './json'

describe('stable JSON', () => {
  it('sorts object keys at every depth', () => {
    expect(stableJson({ b: 1, a: { d: 2, c: [3, 1] } })).toBe(
      stableJson({ a: { c: [3, 1], d: 2 }, b: 1 })
    )
  })

  it('keeps arrays ordered and distinguishes undefined', () => {
    expect(stableJson([1, 2])).not.toBe(stableJson([2, 1]))
    expect(stableJson({ a: undefined })).toBe('{"a":undefined}')
  })
})
