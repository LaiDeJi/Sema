import type { DiscussionMessage } from '../discussion'
import type { LevelRef } from '../levels'
import { composePrompt, sourceBlock, type PromptMessages } from './contract'

export interface IssueDiscussionPromptInput {
  /** The immutable reviewed text; the conversation is grounded in it. */
  text: string
  category: string
  quote: string
  suggestedFix: string
  explanationL1: string
  /** The profile's first language; the answer is written in it. */
  l1: string
  /** The language being practiced, for any example the tutor quotes. */
  targetLanguage: string
  level: LevelRef
  /** The thread before the new question, oldest first. */
  previousMessages: readonly DiscussionMessage[]
  question: string
}

/**
 * One saved follow-up question about one reviewed issue. The model is a tutor
 * answering in L1; it never rewrites the document or returns a replacement the
 * app could apply. The immutable reviewed text, the issue's exact quote/fix,
 * the original explanation, and the earlier thread are the whole snapshot.
 */
export function buildIssueDiscussionMessages(input: IssueDiscussionPromptInput): PromptMessages {
  const lines = [
    ...sourceBlock('Reviewed text (immutable; do not rewrite it)', input.text),
    'Issue under discussion:',
    `Category: ${input.category}`,
    `Quote: ${input.quote}`,
    `Suggested fix: ${input.suggestedFix}`,
    `Original explanation: ${input.explanationL1}`
  ]

  if (input.previousMessages.length > 0) {
    lines.push('Earlier conversation about this issue:')
    for (const message of input.previousMessages) {
      lines.push(`${message.role === 'user' ? 'Learner' : 'Tutor'}: ${message.text}`)
    }
  }

  lines.push(...sourceBlock("Learner's new question (answer this exact question)", input.question))

  return composePrompt({
    feature: 'discussion',
    learner: input,
    task: 'Answer one follow-up question about a single issue in a language learner’s writing.',
    requirements: [
      'Explain the issue clearly and answer the question directly; short examples in the target language are allowed when they help.',
      'This is explanatory only: never rewrite the learner’s text, never produce a replacement paragraph, and never claim that anything was changed.',
      'Use only the reviewed text, the issue details, and the earlier conversation below. If the question is outside that scope, say so briefly and return to this issue.'
    ],
    request: lines
  })
}
