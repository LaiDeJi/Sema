import { describe, expect, it } from 'vitest'
import { maxScrollTop, mirroredScrollTop, scrollFraction } from './scroll-sync'

const box = (scrollTop: number, scrollHeight: number, clientHeight: number) => ({
  scrollTop,
  scrollHeight,
  clientHeight
})

describe('goal-level scroll sync', () => {
  it('measures position as a clamped fraction of each column', () => {
    expect(scrollFraction(box(0, 1000, 400))).toBe(0)
    expect(scrollFraction(box(300, 1000, 400))).toBe(0.5)
    expect(scrollFraction(box(600, 1000, 400))).toBe(1)
    expect(scrollFraction(box(900, 1000, 400))).toBe(1)
    expect(scrollFraction(box(-20, 1000, 400))).toBe(0)
  })

  it('treats a column that cannot scroll as fraction zero', () => {
    expect(maxScrollTop(box(0, 300, 300))).toBe(0)
    expect(scrollFraction(box(0, 200, 300))).toBe(0)
    expect(mirroredScrollTop(box(120, 1000, 400), box(0, 200, 300))).toBe(0)
  })

  it('maps the same fraction onto a taller or shorter column', () => {
    const source = box(300, 1000, 400)
    expect(mirroredScrollTop(source, box(0, 2000, 400))).toBe(800)
    expect(mirroredScrollTop(source, box(0, 500, 400))).toBe(50)
  })

  it('maps edges exactly', () => {
    expect(mirroredScrollTop(box(0, 1000, 400), box(0, 800, 200))).toBe(0)
    expect(mirroredScrollTop(box(600, 1000, 400), box(0, 800, 200))).toBe(600)
  })

  it('rounds the mirrored position to whole pixels', () => {
    expect(mirroredScrollTop(box(333, 1000, 400), box(0, 1000, 400))).toBe(333)
    expect(mirroredScrollTop(box(100, 1000, 400), box(0, 777, 200))).toBe(96)
  })
})
