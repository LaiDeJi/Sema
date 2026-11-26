import { describe, expect, it } from 'vitest'
import { scrollBehaviorFor } from './motion'

describe('JS scroll motion', () => {
  it('uses an instant scroll when reduced motion is requested', () => {
    expect(scrollBehaviorFor(true)).toBe('auto')
  })

  it('keeps the smooth scroll otherwise', () => {
    expect(scrollBehaviorFor(false)).toBe('smooth')
  })
})
