import { describe, expect, it } from 'vitest'
import { assessRefinement } from './refinement-check'

const notes = ['过去时保持一致。', '段落顺序更自然。', '句子衔接更清楚。']

function words(count: number, seed = 'word'): string {
  return Array.from({ length: count }, (_, index) => `${seed}${index}`).join(' ')
}

describe('refinement completeness', () => {
  it('accepts a complete refinement that keeps length and paragraphs', () => {
    const source = [
      'First paragraph with a clear opening.',
      'Second paragraph with details.',
      'Third paragraph closes the story.'
    ].join('\n')
    const refined = [
      'First paragraph with a clearer opening.',
      'Second paragraph keeps the details.',
      'Third paragraph closes the story.'
    ].join('\n')

    expect(
      assessRefinement({
        sourceText: source,
        refinedText: refined,
        notesL1: notes,
        unit: 'word'
      })
    ).toEqual({ complete: true, reasons: [] })
  })

  it('rejects the observed 280-to-38 word collapse', () => {
    const result = assessRefinement({
      sourceText: words(280),
      refinedText: words(38, 'short'),
      notesL1: notes,
      unit: 'word'
    })

    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('source-output-collapse')
  })

  it('rejects a 280-to-38 CJK character collapse with character counting', () => {
    const result = assessRefinement({
      sourceText: '字'.repeat(280),
      refinedText: '短'.repeat(38),
      notesL1: notes,
      unit: 'character'
    })

    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('source-output-collapse')
  })

  it('rejects a flattened nine-line draft returned as one line', () => {
    const source = Array.from(
      { length: 9 },
      (_, index) => `Line ${index + 1} keeps ten words here.`
    ).join('\n')
    const refined = source.replace(/\n/gu, ' ')

    const result = assessRefinement({
      sourceText: source,
      refinedText: refined,
      notesL1: notes,
      unit: 'word'
    })

    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('source-output-line-loss')
  })

  it('rejects an output that explodes far beyond the draft', () => {
    const result = assessRefinement({
      sourceText: words(80),
      refinedText: words(400, 'long'),
      notesL1: notes,
      unit: 'word'
    })

    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('target-length')
  })

  it('rejects a teaching note that quotes text absent from both the draft and the refinement', () => {
    const result = assessRefinement({
      sourceText: 'I walked in that morning and ordered a latte.',
      refinedText: 'I walked in that morning and ordered a latte.',
      notesL1: ['把「never appears in either text」改成了更自然的表达。', ...notes.slice(0, 2)],
      unit: 'word'
    })

    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('notesL1.0.quote-not-found')
  })

  it('keeps short quoted L1 grammar terms readable without flagging them', () => {
    const source = 'I walked in that morning and ordered a latte.'
    const result = assessRefinement({
      sourceText: source,
      refinedText: source,
      notesL1: ['把「过去时」保持一致。', ...notes.slice(0, 2)],
      unit: 'word'
    })

    expect(result).toEqual({ complete: true, reasons: [] })
  })
})
