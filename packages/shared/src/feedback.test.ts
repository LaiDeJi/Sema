import { describe, expect, it } from 'vitest'
import {
  FeedbackOutputSchema,
  FeedbackSchema,
  IMPROVEMENT_NOTE_MAX_CHARS,
  ImprovementOutputSchema,
  ImprovementSchema,
  RevisionFeedbackOutputSchema,
  IssueSchema,
  anchorFeedbackIssues,
  attachFramework,
  assignIssueIds,
  validateIssueSpans
} from './feedback'

const modelOutput = {
  issues: [
    {
      quote: 'go',
      occurrence: 1,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '这段在讲上周末的事，动词要用一般过去时。'
    }
  ],
  summaryL1: '整体意思清楚，问题集中在过去时。',
  estimatedLevel: 'B2'
}

const text = 'Last weekend I go to a coffee shop.'
const storedIssue = {
  quote: 'go',
  start: 15,
  end: 17,
  category: '时态',
  suggestedFix: 'went',
  explanationL1: '这段在讲上周末的事，动词要用一般过去时。'
}
const draft = {
  issues: [storedIssue],
  summaryL1: modelOutput.summaryL1,
  estimatedLevel: 'B2'
}

describe('feedback output (the model payload)', () => {
  it('accepts a bare level code and no issue ids — main attaches both', () => {
    const parsed = FeedbackOutputSchema.parse(modelOutput)
    expect(parsed.estimatedLevel).toBe('B2')
    expect(parsed.issues[0]).not.toHaveProperty('id')
    expect(parsed.issues[0]).not.toHaveProperty('start')
    expect(parsed.issues[0]?.occurrence).toBe(1)
  })

  it('rejects a summary over 200 characters', () => {
    expect(
      FeedbackOutputSchema.safeParse({ ...modelOutput, summaryL1: '字'.repeat(201) }).success
    ).toBe(false)
  })

  it('keeps the revision-only priorIssueId out of a full review payload', () => {
    const parsed = FeedbackOutputSchema.parse({
      ...modelOutput,
      issues: [{ ...modelOutput.issues[0], priorIssueId: 'i1' }]
    })
    expect(parsed.issues[0]).not.toHaveProperty('priorIssueId')
  })

  it('accepts priorIssueId on a revision check payload', () => {
    const parsed = RevisionFeedbackOutputSchema.parse({
      ...modelOutput,
      issues: [{ ...modelOutput.issues[0], priorIssueId: 'i1' }],
      resolvedIssueIds: []
    })
    expect(parsed.issues[0]?.priorIssueId).toBe('i1')
  })

  it('accepts a null priorIssueId on a revision check payload', () => {
    const parsed = RevisionFeedbackOutputSchema.parse({
      ...modelOutput,
      issues: [{ ...modelOutput.issues[0], priorIssueId: null }],
      resolvedIssueIds: []
    })
    expect(parsed.issues[0]?.priorIssueId).toBeNull()
  })

  it('rejects a non-positive occurrence', () => {
    expect(
      FeedbackOutputSchema.safeParse({
        ...modelOutput,
        issues: [{ ...modelOutput.issues[0], occurrence: 0 }]
      }).success
    ).toBe(false)
    expect(
      FeedbackOutputSchema.safeParse({
        ...modelOutput,
        issues: [{ ...modelOutput.issues[0], occurrence: -1 }]
      }).success
    ).toBe(false)
  })
})

describe('improvement output (the model payload)', () => {
  const improved = {
    improvedText: 'Last weekend I went to a coffee shop.',
    notesL1: [] as string[]
  }
  const goalLevel = { framework: 'cefr', level: 'B1' } as const

  it('accepts zero, one, or more than five teaching notes', () => {
    for (const count of [0, 1, 6]) {
      const notesL1 = Array.from({ length: count }, (_, index) => `第${index + 1}条具体修改说明。`)
      expect(ImprovementOutputSchema.parse({ ...improved, notesL1 }).notesL1).toHaveLength(count)
      expect(
        ImprovementSchema.parse({ text: improved.improvedText, notesL1, goalLevel }).notesL1
      ).toHaveLength(count)
    }
  })

  it('keeps the 400-character limit on each teaching note', () => {
    expect(
      ImprovementOutputSchema.safeParse({
        ...improved,
        notesL1: ['字'.repeat(IMPROVEMENT_NOTE_MAX_CHARS)]
      }).success
    ).toBe(true)
    expect(
      ImprovementOutputSchema.safeParse({
        ...improved,
        notesL1: ['字'.repeat(IMPROVEMENT_NOTE_MAX_CHARS + 1)]
      }).success
    ).toBe(false)
  })

  it('still rejects an empty improved text', () => {
    expect(ImprovementOutputSchema.safeParse({ ...improved, improvedText: ' ' }).success).toBe(
      false
    )
  })
})

describe('framework-qualified estimate', () => {
  it('validates the bare code against the profile framework and attaches it', () => {
    const feedback = attachFramework(draft, 'cefr')
    expect(feedback.estimatedLevel).toEqual({ framework: 'cefr', level: 'B2' })
  })

  it('rejects a level from another framework', () => {
    expect(() => attachFramework(draft, 'hsk')).toThrow('estimated-level-invalid')
    expect(() => attachFramework({ ...draft, estimatedLevel: 'N3' }, 'cefr')).toThrow(
      'estimated-level-invalid'
    )
  })
})

describe('settled feedback', () => {
  it('parses the framework-qualified form', () => {
    const feedback = FeedbackSchema.parse({
      ...draft,
      issues: [{ ...storedIssue, id: 'issue-1' }],
      estimatedLevel: { framework: 'cefr', level: 'B2' }
    })
    expect(feedback.estimatedLevel).toEqual({ framework: 'cefr', level: 'B2' })
  })

  it('refuses a bare level, so no report can carry one', () => {
    expect(
      FeedbackSchema.safeParse({
        ...draft,
        issues: [{ ...storedIssue, id: 'issue-1' }]
      }).success
    ).toBe(false)
  })

  it('assigns a stable id to each issue in document order', () => {
    const payload = FeedbackOutputSchema.parse({
      ...modelOutput,
      issues: [
        modelOutput.issues[0],
        {
          ...modelOutput.issues[0],
          quote: 'shop',
          occurrence: 1
        }
      ]
    })
    const anchored = anchorFeedbackIssues(payload.issues, text)
    if (!anchored.ok) throw new Error(anchored.reason)
    let next = 0
    const withIds = assignIssueIds(
      attachFramework({ ...payload, issues: anchored.issues }, 'cefr'),
      () => `i${++next}`
    )

    expect(withIds.issues.map((issue) => issue.id)).toEqual(['i1', 'i2'])
    expect(withIds.issues.map((issue) => issue.quote)).toEqual(['go', 'shop'])
    expect(IssueSchema.safeParse(withIds.issues[0]).success).toBe(true)
  })
})

describe('anchoring model quotes', () => {
  const text = 'Last weekend I go to a coffee shop. Then I go home.'

  it('resolves a unique quote and a repeated quote by 1-based occurrence', () => {
    const result = anchorFeedbackIssues(
      [
        {
          quote: 'coffee',
          occurrence: 1,
          category: '用词',
          suggestedFix: 'café',
          explanationL1: '这里可以用更具体的词。'
        },
        {
          quote: 'go',
          occurrence: 2,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '过去的动作要用过去时。'
        }
      ],
      text
    )

    expect(result).toEqual({
      ok: true,
      issues: [
        {
          quote: 'coffee',
          start: 23,
          end: 29,
          category: '用词',
          suggestedFix: 'café',
          explanationL1: '这里可以用更具体的词。'
        },
        {
          quote: 'go',
          start: 43,
          end: 45,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '过去的动作要用过去时。'
        }
      ]
    })
  })

  it('rejects a quote that is absent or an occurrence beyond the last match', () => {
    const issue = {
      quote: 'go',
      occurrence: 3,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '过去的动作要用过去时。'
    }

    expect(anchorFeedbackIssues([issue], text)).toEqual({
      ok: false,
      reason: 'occurrence-out-of-range'
    })
    expect(anchorFeedbackIssues([{ ...issue, quote: 'gone' }], text)).toEqual({
      ok: false,
      reason: 'quote-not-found'
    })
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
