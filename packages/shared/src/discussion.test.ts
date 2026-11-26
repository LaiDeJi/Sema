import { describe, expect, it } from 'vitest'
import {
  DiscussionMessageSchema,
  DiscussionOutputSchema,
  canRetryDiscussion,
  carryDiscussions,
  discussionMessages,
  type DiscussionMessage
} from './discussion'
import { DocumentSchema } from './documents'
import { buildIssueDiscussionMessages } from './prompts'

const messages: DiscussionMessage[] = [
  {
    id: 'm1',
    role: 'user',
    text: '为什么这里用 went？',
    createdAt: '2026-11-21T08:00:00.000Z'
  },
  {
    id: 'm2',
    role: 'assistant',
    text: '因为 last weekend 指过去的时间。',
    createdAt: '2026-11-21T08:01:00.000Z'
  }
]

describe('discussion contract', () => {
  it('accepts a persisted thread and rejects empty messages', () => {
    expect(DiscussionMessageSchema.parse(messages[0])).toEqual(messages[0])
    expect(DiscussionMessageSchema.safeParse({ ...messages[0], text: '   ' }).success).toBe(false)
    expect(DiscussionOutputSchema.safeParse({ answerL1: '因为这是过去发生的事。' }).success).toBe(
      true
    )
    expect(DiscussionOutputSchema.safeParse({ answerL1: '' }).success).toBe(false)
  })

  it('keeps old versions readable and stores threads when present', () => {
    const baseVersion = {
      id: 'v1',
      documentId: 'd1',
      reviewedAt: '2026-11-21T08:00:00.000Z',
      text: 'Last weekend I go to a coffee shop.',
      issues: [
        {
          id: 'i1',
          quote: 'go',
          start: 15,
          end: 17,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '上周末的事用过去时。'
        }
      ],
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 7,
      model: 'deepseek-chat',
      elapsedMs: 1200
    }
    const old = DocumentSchema.safeParse({
      schemaVersion: 1,
      id: 'd1',
      meta: {
        title: 'A coffee shop',
        kind: 'free',
        targetWords: 100,
        unit: 'word',
        createdAt: '2026-11-21T08:00:00.000Z',
        updatedAt: '2026-11-21T08:00:00.000Z'
      },
      working: { type: 'doc', content: [{ type: 'paragraph' }] },
      versions: [baseVersion]
    })
    expect(old.success).toBe(true)

    const withThread = DocumentSchema.safeParse({
      schemaVersion: 1,
      id: 'd1',
      meta: {
        title: 'A coffee shop',
        kind: 'free',
        targetWords: 100,
        unit: 'word',
        createdAt: '2026-11-21T08:00:00.000Z',
        updatedAt: '2026-11-21T08:00:00.000Z'
      },
      working: { type: 'doc', content: [{ type: 'paragraph' }] },
      versions: [{ ...baseVersion, discussions: { i1: { messages } } }]
    })
    expect(withThread.success).toBe(true)
    if (withThread.success) {
      expect(discussionMessages(withThread.data.versions[0]!.discussions, 'i1')).toEqual(messages)
    }
  })

  it('retries only the latest unanswered question', () => {
    expect(canRetryDiscussion(messages)).toBe(false)
    expect(canRetryDiscussion(messages.slice(0, 1))).toBe(true)
  })

  it('carries only threads whose issue ids survive an unchanged re-review', () => {
    const discussions = {
      i1: { messages },
      i2: { messages: messages.slice(0, 1) }
    }
    expect(carryDiscussions(discussions, ['i1', 'i3'])).toEqual({ i1: { messages } })
    expect(carryDiscussions(discussions, ['i3'])).toBeUndefined()
  })
})

describe('follow-up prompt', () => {
  it('grounds the answer in the immutable text, issue, L1, and earlier thread', () => {
    const { system, prompt } = buildIssueDiscussionMessages({
      text: 'Last weekend I go to a coffee shop.',
      category: '时态',
      quote: 'go',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。',
      l1: 'zh-Hans',
      targetLanguage: 'en',
      level: { framework: 'cefr', level: 'B1' },
      previousMessages: messages,
      question: '那 finished 可以吗？'
    })

    expect(system).toContain('Chinese (Simplified)')
    expect(system).toContain('English')
    expect(system).toContain('CEFR B1')
    expect(system).toMatch(/explanatory only/i)
    expect(prompt).toContain('Last weekend I go to a coffee shop.')
    expect(prompt).toContain('go')
    expect(prompt).toContain('went')
    expect(prompt).toContain('上周末的事用过去时。')
    expect(prompt).toContain('为什么这里用 went？')
    expect(prompt).toContain('因为 last weekend 指过去的时间。')
    expect(prompt).toContain('那 finished 可以吗？')
  })
})
