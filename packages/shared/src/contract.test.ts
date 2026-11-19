import { describe, expect, it } from 'vitest'
import { FeedbackSchema, IssueSchema } from './feedback'
import { JournalEventSchema } from './journal'
import { buildFeedbackMessages, buildTopicMessages } from './prompts'

const validIssue = {
  id: 'i1',
  quote: 'I go to',
  start: 14,
  end: 21,
  category: '时态',
  suggestedFix: 'I went to',
  explanationL1: '这段在讲上周末的事，动词要用一般过去时。'
}

const validFeedback = {
  issues: [validIssue],
  summaryL1: '整体意思清楚，问题集中在过去时。',
  estimatedLevel: 'B1' as const
}

describe('feedback contract', () => {
  it('parses a valid payload', () => {
    const parsed = FeedbackSchema.parse(validFeedback)
    expect(parsed.issues).toHaveLength(1)
    expect(parsed.issues[0]?.category).toBe('时态')
  })

  it('rejects a summary over 200 characters', () => {
    const long = { ...validFeedback, summaryL1: '字'.repeat(201) }
    expect(FeedbackSchema.safeParse(long).success).toBe(false)
  })

  it('rejects negative spans', () => {
    const bad = { ...validIssue, start: -1 }
    expect(IssueSchema.safeParse(bad).success).toBe(false)
  })
})

describe('journal events', () => {
  it('parses a filed issue', () => {
    const event = {
      v: 1,
      id: 'evt-1',
      profileId: 'p1',
      documentId: 'doc-1',
      filedAt: '2026-11-19T08:00:00.000Z',
      source: 'feedback',
      issue: validIssue
    }
    expect(JournalEventSchema.parse(event).issue.quote).toBe('I go to')
  })

  it('rejects a malformed timestamp', () => {
    const event = {
      v: 1,
      id: 'evt-1',
      profileId: 'p1',
      documentId: 'doc-1',
      filedAt: 'yesterday',
      source: 'feedback',
      issue: validIssue
    }
    expect(JournalEventSchema.safeParse(event).success).toBe(false)
  })
})

describe('prompt templates', () => {
  const input = {
    text: 'Last weekend I go to a coffee shop.',
    l1: 'Chinese',
    targetLanguage: 'English',
    level: 'B1' as const,
    scenarios: ['daily diary']
  }

  it('asks for L1 explanations and includes the text', () => {
    const { system, prompt } = buildFeedbackMessages(input)
    expect(system).toContain('Chinese')
    expect(system).toContain('English')
    expect(prompt).toContain(input.text)
  })

  it('shapes topics around weak categories when they exist', () => {
    const { prompt } = buildTopicMessages({
      l1: 'Chinese',
      targetLanguage: 'English',
      level: 'B1',
      scenarios: ['daily diary'],
      weakCategories: ['时态', '介词']
    })
    expect(prompt).toContain('时态')
    expect(prompt).toContain('介词')
  })
})
