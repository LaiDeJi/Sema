import { describe, expect, it } from 'vitest'
import { centeredScrollDelta } from './scroll-center'

const viewport = {
  containerTop: 100,
  containerBottom: 500,
  scrollTop: 200,
  maxScrollTop: 1000
}

describe('centered scroll delta', () => {
  it('centers a target when the container has room', () => {
    expect(centeredScrollDelta({ ...viewport, targetTop: 250, targetBottom: 280 })).toBe(-35)
  })

  it('stops at the top when the target is already near the top', () => {
    expect(
      centeredScrollDelta({ ...viewport, scrollTop: 0, targetTop: 110, targetBottom: 140 })
    ).toBe(0)
  })

  it('stops at the bottom when the target is beyond the last scroll position', () => {
    expect(
      centeredScrollDelta({
        ...viewport,
        scrollTop: 0,
        targetTop: 900,
        targetBottom: 980,
        maxScrollTop: 600
      })
    ).toBe(600)
  })

  it('aligns a target taller than the viewport to the top', () => {
    expect(centeredScrollDelta({ ...viewport, targetTop: 480, targetBottom: 920 })).toBe(380)
  })

  it('centers inside the inset safe area', () => {
    expect(
      centeredScrollDelta(
        { ...viewport, targetTop: 250, targetBottom: 280 },
        { top: 20, bottom: 40 }
      )
    ).toBe(-25)
  })
})
