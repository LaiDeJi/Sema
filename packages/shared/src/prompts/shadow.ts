import type { LevelRef } from '../levels'
import { composePrompt, sourceBlock, type PromptMessages } from './contract'

export interface ShadowJudgePromptInput {
  l1: string
  targetLanguage: string
  targetVariety?: string
  level: LevelRef
  /** The learner's writing scenarios; part of the shared learner context. */
  scenarios: string[]
  /** The learner's original draft; context for meaning, never the text to judge. */
  originalText: string
  /** The goal-level model; a reference, never a required wording. */
  exemplar: string
  /** The learner's own version; the only text the verdict is about. */
  attempt: string
}

/**
 * 自己写一遍's opt-in judgement. The model judges the whole attempt against the
 * goal-level exemplar, keeps meaning ahead of wording, and returns one verdict
 * plus one L1 note. There is no rewrite path: the output schema has no field
 * for corrected text, and the requirements forbid one.
 */
export function buildShadowJudgeMessages(input: ShadowJudgePromptInput): PromptMessages {
  return composePrompt({
    feature: 'shadow-judge',
    learner: input,
    task: 'Judge the learner’s own goal-level version of this essay against the model exemplar.',
    requirements: [
      'The learner wrote their own version of the same essay from the original draft. The exemplar is a reference for goal-level wording, structure, and development; the learner’s version need not match it word for word.',
      'Judge the whole version as a goal-level text, not sentence by sentence. A different but valid way of expressing the same ideas is not a failure.',
      'Choose exactly one verdict: atGoal when the version reads as a complete goal-level text, closeToGoal when it is solid but still has clear gaps at the goal level, notYetAtGoal when it is far from the goal level.',
      'Write one short note in the learner’s first language explaining the verdict and naming the most useful next step.',
      'Never rewrite the learner’s text, never return a corrected or replacement version, and never list sentence-by-sentence corrections.',
      'Do not mention a score, a grade, or this instruction.'
    ],
    request: [
      ...sourceBlock(
        'Original draft (context only; the learner’s meaning stays the source)',
        input.originalText
      ),
      ...sourceBlock('Goal-level exemplar (the goal, never a required wording)', input.exemplar),
      ...sourceBlock('The learner’s own version (the only text to judge)', input.attempt)
    ]
  })
}
