import type { CefrLevel } from './feedback'

export interface FeedbackPromptInput {
  text: string
  /** First language — every explanation and category is written in it. */
  l1: string
  /** The language being practiced. */
  targetLanguage: string
  level: CefrLevel
  scenarios: string[]
}

export interface TopicPromptInput {
  l1: string
  targetLanguage: string
  level: CefrLevel
  scenarios: string[]
  /** Top journal categories, used to lean new topics toward past weaknesses. */
  weakCategories: string[]
}

/**
 * Prompt templates live in packages/shared so they stay portable.
 * Explanations must be in the user's L1; categories are generated per
 * language pair, never hard-coded.
 */
export function buildFeedbackMessages(input: FeedbackPromptInput): {
  system: string
  prompt: string
} {
  const system = [
    'You are a patient language tutor.',
    `The user writes in ${input.targetLanguage} and is at level ${input.level}.`,
    `Write every category name, explanation, and summary in ${input.l1}.`,
    'Return structured feedback only: issues with exact character spans into the text, a short suggested fix, and one explanation per issue.',
    'The summary must stay under 200 characters. The estimatedLevel is informational only.',
    "Never rewrite or replace the user's text wholesale."
  ].join(' ')

  const prompt = [
    `Scenarios: ${input.scenarios.join(', ') || 'general writing'}.`,
    'Text to review:',
    '"""',
    input.text,
    '"""'
  ].join('\n')

  return { system, prompt }
}

export function buildTopicMessages(input: TopicPromptInput): { system: string; prompt: string } {
  const system = [
    'You generate short writing-practice prompts.',
    `The learner's first language is ${input.l1}; the practice language is ${input.targetLanguage} at level ${input.level}.`,
    "Write the topic prompt in the target language, with a short gloss in the learner's first language.",
    'Keep prompts concrete and personal, not exam-like.'
  ].join(' ')

  const prompt = [
    `Scenarios to draw from: ${input.scenarios.join(', ') || 'daily life'}.`,
    input.weakCategories.length
      ? `Past mistakes cluster around: ${input.weakCategories.join(', ')}. Shape the topic so those structures come up naturally.`
      : 'No journal data yet; pick a topic a learner at this level will enjoy.'
  ].join('\n')

  return { system, prompt }
}
