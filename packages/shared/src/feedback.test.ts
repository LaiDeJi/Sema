import { describe, expect, it } from 'vitest'
import {
  FeedbackOutputSchema,
  FeedbackSchema,
  IssueSchema,
  attachFramework,
  assignIssueIds,
  validateIssueSpans
} from './feedback'

const output = {
  issues: [
    {
      quote: 'I go to',
      start: 14,
      end: 21,
      category: '时态',
      suggestedFix: 'I went to',
      explanationL1: '这段在讲上周末的事，动词要用一般过去时。'
    }
  ],
  summaryL1: '整体意思清楚，问题集中在过去时。',
  estimatedLevel: 'B2'
}

describe('feedback output (the model payload)', () => {
  it('accepts a bare level code and no issue ids — main attaches both', () => {
    const parsed = FeedbackOutputSchema.parse(output)
    expect(parsed.estimatedLevel).toBe('B2')
    expect(parsed.issues[0]).not.toHaveProperty('id')
  })

  it('rejects a summary over 200 characters', () => {
    expect(FeedbackOutputSchema.safeParse({ ...output, summaryL1: '字'.repeat(201) }).success).toBe(
      false
    )
  })

  it('rejects negative or inverted spans', () => {
    expect(
      FeedbackOutputSchema.safeParse({
        ...output,
        issues: [{ ...output.issues[0], start: -1 }]
      }).success
    ).toBe(false)
    expect(
      FeedbackOutputSchema.safeParse({
        ...output,
        issues: [{ ...output.issues[0], start: 20, end: 10 }]
      }).success
    ).toBe(false)
  })
})

describe('framework-qualified estimate', () => {
  it('validates the bare code against the profile framework and attaches it', () => {
    const feedback = attachFramework(FeedbackOutputSchema.parse(output), 'cefr')
    expect(feedback.estimatedLevel).toEqual({ framework: 'cefr', level: 'B2' })
  })

  it('rejects a level from another framework', () => {
    expect(() => attachFramework(FeedbackOutputSchema.parse(output), 'hsk')).toThrow(
      'estimated-level-invalid'
    )
    expect(() =>
      attachFramework(FeedbackOutputSchema.parse({ ...output, estimatedLevel: 'N3' }), 'cefr')
    ).toThrow('estimated-level-invalid')
  })
})

describe('settled feedback', () => {
  it('parses the framework-qualified form', () => {
    const feedback = FeedbackSchema.parse({
      ...output,
      issues: [{ ...output.issues[0], id: 'issue-1' }],
      estimatedLevel: { framework: 'cefr', level: 'B2' }
    })
    expect(feedback.estimatedLevel).toEqual({ framework: 'cefr', level: 'B2' })
  })

  it('refuses a bare level, so no report can carry one', () => {
    expect(
      FeedbackSchema.safeParse({
        ...output,
        issues: [{ ...output.issues[0], id: 'issue-1' }]
      }).success
    ).toBe(false)
  })

  it('assigns a stable id to each issue in document order', () => {
    const payload = FeedbackOutputSchema.parse({
      ...output,
      issues: [output.issues[0]!, { ...output.issues[0]!, quote: 'shop', start: 30, end: 34 }]
    })
    let next = 0
    const withIds = assignIssueIds(attachFramework(payload, 'cefr'), () => `i${++next}`)

    expect(withIds.issues.map((issue) => issue.id)).toEqual(['i1', 'i2'])
    expect(withIds.issues.map((issue) => issue.quote)).toEqual(['I go to', 'shop'])
    expect(IssueSchema.safeParse(withIds.issues[0]).success).toBe(true)
  })
})

describe('span validation', () => {
  const text = 'Last weekend I go to a coffee shop.'

  it('accepts spans whose quote is exactly the sliced text', () => {
    expect(validateIssueSpans([{ quote: 'I go to', start: 13, end: 20 }], text)).toEqual({
      ok: true
    })
  })

  it('rejects a span whose quote does not match the document text', () => {
    expect(validateIssueSpans([{ quote: 'I goes', start: 13, end: 19 }], text)).toEqual({
      ok: false,
      reason: 'quote-mismatch'
    })
  })

  it('rejects a span outside the text', () => {
    expect(validateIssueSpans([{ quote: 'shop', start: 90, end: 94 }], text)).toEqual({
      ok: false,
      reason: 'span-out-of-range'
    })
  })
})
