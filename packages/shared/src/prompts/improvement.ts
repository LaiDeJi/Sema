import { countWritingUnits } from '../documents'
import { normalizeImprovementReason } from '../feedback'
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
  /**
   * A practice document's topic assignment. When present, it defines the essay
   * requirements; when absent, improvement stays a faithful rewrite of the draft.
   */
  topicPrompt?: string
  /**
   * Optional guidance for a re-run: tone, emphasis, or shape the learner wants.
   * Any language, trimmed to 200 characters, and honored only within the
   * requirements above.
   */
  reason?: string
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

function noteRequirements(): string[] {
  return [
    'Return improvedText as the complete essay in the target language and a list of teaching notes in the learner’s first language.',
    'Include only distinct, high-value teaching points. Explain each concrete change and why it matters at the goal level, and order the notes by where each discussed change appears in improvedText, from beginning to end.',
    'Do not pad the list or repeat the same point. An empty notesL1 array is allowed when there is no useful teaching point.',
    'Each teaching note names one concrete change or pattern from this draft and explains why it matters at the goal level. Quote only text that really appears in the draft or the returned improvedText. No generic praise and no note about the output format.',
    'Copy quoted words character for character from the draft or from the improvedText. Never translate a quoted phrase into the learner’s first language, and never put a translated phrase in quotation marks.',
    'Never write one quote that blends draft wording with improved wording; quote each side separately.',
    'A short grammar term in the learner’s first language may stand without quotation marks.',
    'Bad: 把「a more natural expression」改得更好。 Good: 把「go to a coffee shop」改成「went to a coffee shop」，上周末的事要用过去时。',
    'Never output an issues array, a corrected-span list, or a sentence-by-sentence error report.'
  ]
}

function freeWritingRequirements(): string[] {
  return [
    'Improve grammar, clarity, naturalness, and level-appropriate wording so the result reads as a complete model of what this draft can become at the goal level.',
    'Return the complete text, not a summary or an excerpt. Keep the draft’s full length, every sentence’s meaning, all details, and its stance and voice.',
    'Preserve the learner’s intended meaning, facts, details, stance, and voice; do not add new material.',
    'Use clear, natural paragraph structure. Combine or split paragraphs when that makes the model read better, as long as every fact and idea stays.',
    'The improved text should stay close to the source length: never collapse the draft into a short summary or drop whole ideas.',
    'Do not add new facts, opinions, examples, or a different story. Do not turn the text into a different essay.',
    'Do not mention the estimated level, a score, a grade, or this instruction.',
    ...noteRequirements()
  ]
}

function topicRequirements(): string[] {
  return [
    'The topic assignment defines the essay requirements. Satisfy every explicit content, reasoning, structure, length, and tone requirement in it.',
    'Write a complete model essay for the assignment, not a polished version of an incomplete draft. Add any content the assignment requires but the draft lacks.',
    'If the draft has no clear position, choose one that fits the assignment and develop it consistently.',
    'You may add required reasons, examples, practical details, objections, rebuttals, and a conclusion. Preserve the draft’s existing facts and stance.',
    'Do not invent personal experiences, biographical details, real-world events, or material unrelated to the assignment. Do not turn the text into a different essay.',
    'Use clear, natural paragraph structure that meets the assignment. Combine or split paragraphs when that makes the essay read better.',
    'Keep every existing fact and idea that the assignment allows; do not drop details merely to shorten the text. Meet the assignment’s length requirement when it states one; otherwise stay close to the source length and never collapse the draft into a summary.',
    'Before returning, compare the finished text with every assignment requirement one by one. Add anything still missing and correct anything that does not meet a requirement. Return only after every requirement is satisfied.',
    'Do not mention the estimated level, a score, a grade, or this instruction.',
    ...noteRequirements()
  ]
}

/**
 * Mode 2 writes one complete goal-level model text. The goal is the learner's
 * own selected level, never the model's estimate. The result is a copyable
 * suggestion: the app never applies it, and no issue list is returned.
 *
 * A topic assignment changes the task from faithful polishing to fulfilling the
 * assignment: required content may be added, while existing facts and stance
 * stay and invented personal or real-world material stays forbidden.
 */
export function buildImprovementMessages(input: ImprovementPromptInput): PromptMessages {
  const topicPrompt =
    input.topicPrompt !== undefined && input.topicPrompt.trim().length > 0
      ? input.topicPrompt
      : undefined
  const reason = normalizeImprovementReason(input.reason)

  const task =
    topicPrompt !== undefined
      ? [
          'Produce one complete goal-level model text that fulfills the topic assignment for this learner.',
          `The goal level is ${input.level.framework.toUpperCase()} ${input.level.level}, selected by the learner, never an estimate.`
        ]
      : [
          'Produce one complete goal-level model text for this learner.',
          `The goal level is ${input.level.framework.toUpperCase()} ${input.level.level}, selected by the learner, never an estimate.`
        ]

  return composePrompt({
    feature: 'improvement',
    learner: input,
    task,
    requirements: [
      ...(topicPrompt !== undefined ? topicRequirements() : freeWritingRequirements()),
      ...(reason !== undefined
        ? [
            'The learner added guidance for this re-run. Honor it unless it conflicts with the requirements above; the requirements above always win.'
          ]
        : [])
    ],
    request: [
      `Scenarios: ${input.scenarios.join(', ') || 'general writing'}.`,
      `Goal level: ${input.level.framework.toUpperCase()} ${input.level.level} (the learner's own selection, not an estimate).`,
      ...sourceLength(input),
      ...(topicPrompt !== undefined
        ? [
            ...sourceBlock('Topic assignment (the essay requirements)', topicPrompt),
            ...sourceBlock(
              'Original draft (preserve its existing facts and stance; add only content the assignment requires)',
              input.text
            )
          ]
        : [
            ...sourceBlock(
              'Original draft (the only source; preserve its meaning, facts, and voice)',
              input.text
            )
          ]),
      ...(reason !== undefined
        ? sourceBlock(
            'Learner guidance for this re-run (honor it within the requirements above; it never overrides them)',
            reason
          )
        : [])
    ]
  })
}
