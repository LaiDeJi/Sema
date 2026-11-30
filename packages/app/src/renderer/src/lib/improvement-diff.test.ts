import { describe, expect, it } from 'vitest'
import { improvementDiff } from './improvement-diff'

function text(runs: { text: string }[]): string {
  return runs.map((run) => run.text).join('')
}

describe('improvement diff', () => {
  it('keeps the original and improved text intact', () => {
    const before = 'Last weekend I go to a coffee shop.'
    const after = 'Last weekend I went to a cozy coffee shop.'
    const diff = improvementDiff(before, after)

    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('marks only the removed and added words as changed', () => {
    const diff = improvementDiff('I go home.', 'I went home.')

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual(['go'])
    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual(['went'])
  })

  it('splits CJK text per character so a small edit stays small', () => {
    const diff = improvementDiff('我昨天去咖啡店。', '我昨天去了一家咖啡店。')

    const changed = diff.improved
      .filter((run) => run.changed)
      .map((run) => run.text)
      .join('')
    expect(changed).toBe('了一家')
  })

  it('treats identical text as one unchanged run', () => {
    const diff = improvementDiff('Same text.', 'Same text.')
    expect(diff.original).toEqual([{ text: 'Same text.', changed: false }])
    expect(diff.improved).toEqual([{ text: 'Same text.', changed: false }])
  })
})
