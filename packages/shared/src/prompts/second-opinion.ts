import { composePrompt, sourceBlock, type PromptMessages } from './contract'

export interface SecondOpinionPromptInput {
  /** The immutable sentence snapshot from the journal event. */
  sentence: string
  /** The issue's target span inside that sentence, exactly as stored. */
  target: string
  /** The profile's first language; the reason is written in it. */
  l1: string
}

/**
 * The second opinion's whole snapshot (#25): one stored sentence, its marked
 * span, and the profile's L1. The document, category, fix, explanation, and
 * target-language config are deliberately absent.
 */
export function buildSecondOpinionMessages(input: SecondOpinionPromptInput): PromptMessages {
  return composePrompt({
    feature: 'second-opinion',
    learner: { l1: input.l1 },
    task: 'Give a second opinion on one marked span in one sentence written by a language learner.',
    requirements: [
      'Decide only whether the marked span is actually an error in this sentence.',
      'Set agrees to true when it is NOT an error (a false positive); set agrees to false when it is an error.',
      'When you disagree, write one short reason in the learner’s first language, under 120 characters. Leave the reason empty when you agree.',
      'Do not rewrite the sentence, do not add other issues, and do not comment on anything outside the marked span.'
    ],
    request: [
      ...sourceBlock('Sentence', input.sentence),
      `Marked span: ${JSON.stringify(input.target)}`,
      'Is the marked span an error?'
    ]
  })
}
