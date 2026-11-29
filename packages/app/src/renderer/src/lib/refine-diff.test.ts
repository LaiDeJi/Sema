import { describe, expect, it } from 'vitest'
import { refinementDiff } from './refine-diff'

function text(runs: { text: string }[]): string {
  return runs.map((run) => run.text).join('')
}

describe('refinement diff', () => {
  it('keeps the original and refined text intact', () => {
    const before = 'Last weekend I go to a coffee shop.'
    const after = 'Last weekend I went to a cozy coffee shop.'
    const diff = refinementDiff(before, after)

    expect(text(diff.original)).toBe(before)
    expect(text(diff.refined)).toBe(after)
  })

  it('marks only the removed and added words as changed', () => {
    const diff = refinementDiff('I go home.', 'I went home.')

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual(['go'])
    expect(diff.refined.filter((run) => run.changed).map((run) => run.text)).toEqual(['went'])
  })

  it('splits CJK text per character so a small edit stays small', () => {
    const diff = refinementDiff('我昨天去咖啡店。', '我昨天去了一家咖啡店。')

    const changed = diff.refined
      .filter((run) => run.changed)
      .map((run) => run.text)
      .join('')
    expect(changed).toBe('了一家')
  })

  it('treats identical text as one unchanged run', () => {
    const diff = refinementDiff('Same text.', 'Same text.')
    expect(diff.original).toEqual([{ text: 'Same text.', changed: false }])
    expect(diff.refined).toEqual([{ text: 'Same text.', changed: false }])
  })
})
