import { IMPROVEMENT_NOTE_MAX, IMPROVEMENT_NOTE_MIN } from '../feedback'
import { countWritingUnits } from '../documents'
import type { LevelRef } from '../levels'
import { TARGET_UNIT_LABELS, type TargetUnit } from '../languages'
import { composePrompt, sourceBlock, type PromptMessages } from './contract'

export interface ImprovementPromptInput {
  text: string
  /** First language — every teaching note is written in it. */
  l1: string
  targetLanguage: string
  targetVariety?: string
  /** The learner's self-selected goal level, never an estimated level. */
  level: LevelRef
  scenarios: string[]
  /** The document's counting class and practice target, request context only. */
  unit?: TargetUnit
  targetWords?: number
}

function unitLabel(unit: TargetUnit, count: number): string {
  const label = TARGET_UNIT_LABELS[unit].en
  return count === 1 ? label : `${label}s`
}

function sourceLength(input: ImprovementPromptInput): string[] {
  if (input.unit === undefined) return []
  const count = countWritingUnits(input.text, input.unit)
  return [
    `Source length: ${count} ${unitLabel(input.unit, count)}.`,
    ...(input.targetWords !== undefined
      ? [`Practice target: ${input.targetWords} ${unitLabel(input.unit, input.targetWords)}.`]
      : [])
  ]
}

/**
 * Mode 2 writes one complete goal-level model text. The goal is the learner's
 * own selected level, never the model's estimate. The result is a copyable
 * suggestion: the app never applies it, and no issue list is returned.
 */
export function buildImprovementMessages(input: ImprovementPromptInput): PromptMessages {
  return composePrompt({
    feature: 'improvement',
    learner: input,
    task: [
      'Produce one complete goal-level model text for this learner.',
      `The goal level is ${input.level.framework.toUpperCase()} ${input.level.level}, selected by the learner, never an estimate.`
    ],
    requirements: [
      'Improve grammar, clarity, naturalness, and level-appropriate wording so the result reads as a complete model of what this draft can become at the goal level.',
      'Return the complete text, not a summary or an excerpt. Keep the draft’s full length, every sentence’s meaning, all details, and its stance and voice.',
      'Preserve the learner’s intended meaning, facts, details, stance, and voice; do not add new material.',
      'Use clear, natural paragraph structure. Combine or split paragraphs when that makes the model read better, as long as every fact and idea stays.',
      'The improved text should stay close to the source length: never collapse the draft into a short summary or drop whole ideas.',
      'Do not add new facts, opinions, examples, or a different story. Do not turn the text into a different essay.',
      'Do not mention the estimated level, a score, a grade, or this instruction.',
      `Return improvedText as the complete essay in the target language and ${IMPROVEMENT_NOTE_MIN} to ${IMPROVEMENT_NOTE_MAX} teaching notes in the learner’s first language.`,
      'Each teaching note names one concrete change or pattern from this draft and explains why it matters at the goal level. Quote only text that really appears in the draft or the returned improvedText. No generic praise and no note about the output format.',
      'Never output an issues array, a corrected-span list, or a sentence-by-sentence error report.'
    ],
    request: [
      `Scenarios: ${input.scenarios.join(', ') || 'general writing'}.`,
      `Goal level: ${input.level.framework.toUpperCase()} ${input.level.level} (the learner's own selection, not an estimate).`,
      ...sourceLength(input),
      ...sourceBlock(
        'Original draft (the only source; preserve its meaning, facts, and voice)',
        input.text
      )
    ]
  })
}
