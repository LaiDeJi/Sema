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

  it('coalesces a multiword insertion into one changed run', () => {
    const before = 'I like tea.'
    const after = 'I really enjoy tea.'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual(['like'])
    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual([
      'really enjoy'
    ])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('coalesces a multiword deletion into one changed run', () => {
    const before = 'I really enjoy tea.'
    const after = 'I like tea.'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual([
      'really enjoy'
    ])
    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual(['like'])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('coalesces changed words across inline spaces and tabs', () => {
    const before = 'I like tea.'
    const after = 'I like really\t \tenjoy tea.'
    const diff = improvementDiff(before, after)

    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual([
      'really\t \tenjoy'
    ])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('keeps commas between changed words as a boundary', () => {
    const before = 'Red, blue.'
    const after = 'Green, yellow.'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual([
      'Red',
      'blue'
    ])
    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual([
      'Green',
      'yellow'
    ])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('keeps sentence punctuation between changed words as a boundary', () => {
    const before = 'Red. Blue.'
    const after = 'Green. Yellow.'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual([
      'Red',
      'Blue'
    ])
    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual([
      'Green',
      'Yellow'
    ])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('keeps paragraph and newline boundaries between changed words', () => {
    const before = 'Red \n Blue'
    const after = 'Green \n Yellow'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual([
      'Red',
      'Blue'
    ])
    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual([
      'Green',
      'Yellow'
    ])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('treats straight and curly apostrophes as the same wording', () => {
    const before = "I don't think it's fair."
    const after = 'I don’t think it’s fair.'
    const diff = improvementDiff(before, after)

    expect(diff.original.every((run) => !run.changed)).toBe(true)
    expect(diff.improved.every((run) => !run.changed)).toBe(true)
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('ignores curly versus straight quotation marks and dash variants', () => {
    const before = 'She said "well-being" - "that\'s enough."'
    const after = 'She said “well–being” – “that’s enough.”'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed)).toEqual([])
    expect(diff.improved.filter((run) => run.changed)).toEqual([])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('treats a three-dot ellipsis and the single ellipsis character as the same wording', () => {
    const before = 'Wait... I need a moment.'
    const after = 'Wait… I need a moment.'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed)).toEqual([])
    expect(diff.improved.filter((run) => run.changed)).toEqual([])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('marks only the real edit beside an ellipsis glyph difference', () => {
    const before = 'I think... maybe later.'
    const after = 'I think… perhaps later.'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual(['maybe'])
    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual(['perhaps'])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('keeps an ellipsis beside punctuation edits as unchanged wording', () => {
    const before = 'She paused... "well, maybe."'
    const after = 'She paused… “well, perhaps.”'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual(['maybe'])
    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual(['perhaps'])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })

  it('marks only real wording edits beside glyph-only differences', () => {
    const before = "“I don't like it” - she said."
    const after = '“I don’t love it” – she said.'
    const diff = improvementDiff(before, after)

    expect(diff.original.filter((run) => run.changed).map((run) => run.text)).toEqual(['like'])
    expect(diff.improved.filter((run) => run.changed).map((run) => run.text)).toEqual(['love'])
    expect(text(diff.original)).toBe(before)
    expect(text(diff.improved)).toBe(after)
  })
})
