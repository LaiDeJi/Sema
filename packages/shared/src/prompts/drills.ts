import type { LevelRef } from '../levels'
import { composePrompt, sourceBlock, type PromptMessages } from './contract'

export interface DrillGenerationItem {
  /** The `issue` event the instruction is for. */
  sourceEventId: string
  category: string
  /** The immutable journal sentence. */
  sentence: string
  targetStart: number
  targetEnd: number
}

export interface DrillGenerationPromptInput {
  l1: string
  targetLanguage: string
  level: LevelRef
  exercises: DrillGenerationItem[]
}

export interface DrillJudgePromptInput {
  l1: string
  targetLanguage: string
  level: LevelRef
  category: string
  sentence: string
  targetStart: number
  targetEnd: number
  /** The learner's final answer. */
  answer: string
  /** The journal's stored suggestion: reference only, never a required string. */
  suggestedFix: string
}

/**
 * The one span is shown as `[[[…]]]` so the model never has to compute offsets
 * and never has a reason to repeat or rewrite the sentence.
 */
function markedSentence(sentence: string, start: number, end: number): string {
  const from = Math.max(0, Math.min(start, sentence.length))
  const to = Math.max(from, Math.min(end, sentence.length))
  return `${sentence.slice(0, from)}[[[${sentence.slice(from, to)}]]]${sentence.slice(to)}`
}

/**
 * Drill generation writes instructions only. The sentence stays the user's own,
 * the target span is already chosen, and the stored fix is deliberately absent
 * from the prompt so the instruction cannot turn the task into copying.
 */
export function buildDrillGenerationMessages(input: DrillGenerationPromptInput): PromptMessages {
  return composePrompt({
    feature: 'drill-generation',
    learner: input,
    task: "Write short instructions for a rewrite drill built from the learner's own past sentences.",
    requirements: [
      'Write every instruction in the learner’s first language, in one or two short sentences.',
      'Return one short instruction per selected exercise, addressed by its id.',
      'One exercise has exactly one underlined target span; the instruction names what to check there and nothing else.',
      'Never state or include the fix, a replacement word, a corrected form, or the corrected sentence in the instruction.',
      'Never rewrite the sentence and never correct it; the learner edits the underlined span.',
      'Ignore other errors in the sentence: they are out of scope for this exercise.'
    ],
    request: [
      'Exercises (the only source of ids and sentences; quote them exactly as shown):',
      ...input.exercises.flatMap((exercise, index) => [
        `${index + 1}. id: ${exercise.sourceEventId}`,
        `   category: ${exercise.category}`,
        ...sourceBlock(
          '   Sentence with the target span marked [[[...]]]',
          markedSentence(exercise.sentence, exercise.targetStart, exercise.targetEnd)
        )
      ])
    ]
  })
}

/**
 * Judging checks exactly two things: the answer keeps the original meaning and
 * the underlined span is corrected. Other errors do not count, the stored fix
 * is a reference rather than a required string, and the output is an L1 note —
 * never a rewrite the app could apply.
 */
export function buildDrillJudgeMessages(input: DrillJudgePromptInput): PromptMessages {
  return composePrompt({
    feature: 'drill-judge',
    learner: input,
    task: 'Judge one rewrite exercise.',
    requirements: [
      'Judge exactly two things: the answer keeps the original meaning, and the underlined target span is corrected.',
      'Other errors or issues in the sentence do not count; never ask for more than the target span.',
      'The suggested fix from the original review is a reference only; the answer need not match it word for word.',
      'Choose one verdict: solved when both criteria hold, partial when the span is improved but not corrected or the meaning is intact with a remaining problem in the span, offTarget when the meaning changed.',
      'Write the note in the learner’s first language, in one or two short sentences, explaining the verdict.',
      'Never rewrite the whole sentence and never return a replacement text to apply.'
    ],
    request: [
      `Category: ${input.category}`,
      `Original sentence with the target span marked [[[...]]]: ${markedSentence(
        input.sentence,
        input.targetStart,
        input.targetEnd
      )}`,
      `Suggested fix from the original review (reference only): ${input.suggestedFix}`,
      ...sourceBlock("The learner's answer (the only text to assess)", input.answer)
    ]
  })
}
