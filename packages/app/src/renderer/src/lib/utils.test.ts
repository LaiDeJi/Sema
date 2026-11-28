import { describe, expect, it } from 'vitest'
import { buttonVariants } from '../components/ui/button'
import { cn } from './utils'

function classes(value: string): string[] {
  return value.split(/\s+/u).filter(Boolean)
}

describe('cn with the named UI chrome scale', () => {
  it('keeps the default button size and its accent ink together', () => {
    const merged = classes(cn(buttonVariants()))
    expect(merged).toContain('text-control')
    expect(merged).toContain('text-accent-ink')
    expect(merged).not.toContain('text-small-control')
  })

  it('keeps the compact button size and its accent ink together', () => {
    const merged = classes(cn(buttonVariants({ size: 'sm' })))
    expect(merged).toContain('text-small-control')
    expect(merged).toContain('text-accent-ink')
    expect(merged).not.toContain('text-control')
  })

  it('merges named sizes with colours without treating one as the other', () => {
    expect(cn('text-control text-accent-ink')).toBe('text-control text-accent-ink')
    expect(cn('text-control text-accent-ink', 'text-caption')).toBe('text-accent-ink text-caption')
    expect(cn('text-small-control text-accent-ink', 'text-control text-ink')).toBe(
      'text-control text-ink'
    )
    expect(cn('text-body text-ink', 'text-section text-feedback')).toBe(
      'text-section text-feedback'
    )
  })
})
