import { describe, expect, it } from 'vitest'
import type { Issue } from '@sema/shared'
import { reviewParagraphs } from './review'

function issue(id: string, start: number, end: number): Issue {
  return {
    id,
    quote: 'q',
    start,
    end,
    category: '时态',
    suggestedFix: 'fix',
    explanationL1: '解释'
  }
}

describe('review paragraphs', () => {
  it('splits the immutable text at newlines and keeps plain runs together', () => {
    const paragraphs = reviewParagraphs('First line\nSecond line', [])
    expect(paragraphs).toHaveLength(2)
    expect(paragraphs[0]?.segments).toEqual([{ text: 'First line', issueId: null }])
    expect(paragraphs[1]?.segments).toEqual([{ text: 'Second line', issueId: null }])
  })

  it('splits a paragraph around an issue and marks only the quote', () => {
    const paragraphs = reviewParagraphs('Last weekend I go to a shop.', [issue('i1', 15, 17)])
    expect(paragraphs[0]?.segments).toEqual([
      { text: 'Last weekend I ', issueId: null },
      { text: 'go', issueId: 'i1' },
      { text: ' to a shop.', issueId: null }
    ])
  })

  it('keeps a mark that starts at the paragraph start or ends at its end', () => {
    expect(reviewParagraphs('go now', [issue('i1', 0, 2)])[0]?.segments).toEqual([
      { text: 'go', issueId: 'i1' },
      { text: ' now', issueId: null }
    ])
    expect(reviewParagraphs('go now', [issue('i1', 3, 6)])[0]?.segments).toEqual([
      { text: 'go ', issueId: null },
      { text: 'now', issueId: 'i1' }
    ])
  })

  it('splits a mark that crosses a newline into one fragment per paragraph', () => {
    // "I go\nto a shop" with a span over "go\nto".
    const paragraphs = reviewParagraphs('I go\nto a shop', [issue('i1', 2, 7)])
    expect(paragraphs[0]?.segments.at(-1)).toEqual({ text: 'go', issueId: 'i1' })
    expect(paragraphs[1]?.segments[0]).toEqual({ text: 'to', issueId: 'i1' })
  })

  it('gives overlapping text to the earlier issue so no character renders twice', () => {
    const paragraphs = reviewParagraphs('abcdef', [issue('i1', 1, 4), issue('i2', 2, 5)])
    expect(paragraphs[0]?.segments).toEqual([
      { text: 'a', issueId: null },
      { text: 'bcd', issueId: 'i1' },
      { text: 'e', issueId: 'i2' },
      { text: 'f', issueId: null }
    ])
  })

  it('ignores an out-of-range or empty span instead of breaking the report', () => {
    const paragraphs = reviewParagraphs('abc', [issue('bad', 2, 9), issue('empty', 1, 1)])
    expect(paragraphs[0]?.segments).toEqual([{ text: 'abc', issueId: null }])
  })

  it('keeps an empty paragraph visible', () => {
    expect(reviewParagraphs('a\n\nb', [])).toHaveLength(3)
    expect(reviewParagraphs('a\n\nb', [])[1]?.segments).toEqual([{ text: '', issueId: null }])
  })
})
