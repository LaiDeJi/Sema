import { describe, expect, it } from 'vitest'
import { scrollEdge } from './scroll-edges'

describe('scroll edge', () => {
  it('reports the top at zero', () => {
    expect(scrollEdge(0, 400, 1_000)).toBe('top')
  })

  it('reports the bottom at the last scrollable pixel', () => {
    expect(scrollEdge(600, 400, 1_000)).toBe('bottom')
  })

  it('reports neither edge in the middle', () => {
    expect(scrollEdge(250, 400, 1_000)).toBeNull()
  })

  it('treats a one-pixel fractional offset as the edge', () => {
    expect(scrollEdge(0.8, 400, 1_000)).toBe('top')
    expect(scrollEdge(599.2, 400, 1_000)).toBe('bottom')
  })

  it('reports no edge when the content does not scroll', () => {
    expect(scrollEdge(0, 400, 400)).toBeNull()
  })
})
