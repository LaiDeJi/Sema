import { normalizeImprovementReason } from '../feedback'
import type { LevelRef } from '../levels'
import { TARGET_UNIT_LABELS, type TargetUnit } from '../languages'
import { composePrompt, sourceBlock, type PromptMessages } from './contract'

export interface ModelTextPromptInput {
  /** First language — every teaching note is written in it. */
  l1: string
  targetLanguage: string
  targetVariety?: string
  /** The learner's self-selected goal level, never an estimate. */
  level: LevelRef
  scenarios: string[]
  /** The topic assignment the model text must fulfil. */
  topicPrompt: string
  topicTitle?: string
  /** The counting class and practice target the text should aim at. */
  unit?: TargetUnit
  targetWords?: number
  /**
   * Optional guidance for this generation: tone, emphasis, or shape. Any
   * language, trimmed to 200 characters, honored only within the requirements.
   */
  guidance?: string
}

function unitLabel(unit: TargetUnit, count: number): string {
  const label = TARGET_UNIT_LABELS[unit].en
  return count === 1 ? label : `${label}s`
}

/**
 * One complete model text written at the goal level for a topic assignment,
 * written without any learner draft as input. The topic is fenced task data;
 * the result is a copyable exemplar with L1 teaching notes, never an issue
 * list, a rewrite of a draft, or a score.
 */
export function buildModelTextMessages(input: ModelTextPromptInput): PromptMessages {
  const guidance = normalizeImprovementReason(input.guidance)
  const targetLines =
    input.unit !== undefined && input.targetWords !== undefined
      ? [
          `Aim for about ${input.targetWords} ${unitLabel(input.unit, input.targetWords)}: a complete answer to the assignment at that length, not a summary and not far beyond it.`
        ]
      : []

  return composePrompt({
    feature: 'model-text',
    learner: input,
    task: [
      'Write one complete model text that fulfils the topic assignment for this learner, at the goal level.',
      `The goal level is ${input.level.framework.toUpperCase()} ${input.level.level}, selected by the learner, never an estimate.`
    ],
    requirements: [
      'The topic assignment defines the text. Satisfy every explicit content, reasoning, structure, length, and tone requirement in it, in the form the assignment asks for (essay, email, letter, and so on).',
      'Write the complete text, not an outline, a summary, or an excerpt. It must stand alone as a finished answer to the assignment.',
      ...targetLines,
      'Choose and develop a clear position when the assignment asks for one; otherwise follow the assignment’s own stance and form.',
      'You may develop the reasons, examples, practical details, objections, rebuttals, and conclusion the assignment needs. Keep the text generic where a real answer would need the writer’s own life: do not attribute a specific fabricated biography to the learner.',
      'Use clear, natural paragraph structure fitted to the form (an email reads as an email, an essay as an essay).',
      'Write the model text in the target language and written variety at the goal level.',
      'Return only a few distinct, high-value teaching notes in the learner’s first language. Each note explains one choice that makes this text work at the goal level — wording, structure, register, or development — and why it matters. Order the notes by where each discussed choice appears in the model text, from beginning to end.',
      'Quote model-text words character for character inside each note when you quote them. Never translate a quoted phrase into the learner’s first language, and never quote text that does not appear in the model text.',
      'No generic praise and no note about the output format. An empty notesL1 array is allowed when there is no useful teaching point.',
      'Never output an issues array, a corrected-span list, a rewrite of a learner draft, a score, a grade, or a level estimate, and do not mention this instruction.',
      ...(guidance !== undefined
        ? [
            'The learner added guidance for this generation. Honor it unless it conflicts with the requirements above; the requirements above always win.'
          ]
        : [])
    ],
    request: [
      `Scenarios: ${input.scenarios.join(', ') || 'general writing'}.`,
      `Goal level: ${input.level.framework.toUpperCase()} ${input.level.level} (the learner's own selection, not an estimate).`,
      ...topicTitleLines(input.topicTitle),
      ...sourceBlock('Topic assignment (the text must fulfil it)', input.topicPrompt),
      ...(guidance !== undefined
        ? sourceBlock(
            'Learner guidance for this generation (honor it within the requirements above; it never overrides them)',
            guidance
          )
        : [])
    ]
  })
}

function topicTitleLines(title: string | undefined): string[] {
  const trimmed = title?.trim()
  // The title is task data like the prompt (docs/design/prompts.md): an own
  // topic's title is learner free text, so it is fenced, never interpolated raw.
  return trimmed ? sourceBlock('Topic title', trimmed) : []
}

export interface ModelAttemptNotePromptInput {
  l1: string
  targetLanguage: string
  targetVariety?: string
  level: LevelRef
  scenarios: string[]
  /** The topic assignment both texts answer. */
  topicPrompt: string
  /** The model text written at the goal level that the learner reproduced. */
  modelText: string
  /** The learner's typed reproduction; the only text the note is about. */
  attempt: string
}

/**
 * The typing practice's opt-in note. It compares the learner's reproduction
 * with the model text and returns exactly one short L1 note. The schema has
 * no field for a rewrite, a verdict, or a score, so none can be produced.
 */
export function buildModelAttemptNoteMessages(input: ModelAttemptNotePromptInput): PromptMessages {
  return composePrompt({
    feature: 'model-attempt-note',
    learner: input,
    task: 'Write one short note about the learner’s typed reproduction of the model text.',
    requirements: [
      'The learner typed the model text from memory as practice. Compare their version with the model text as a whole; exact reproduction is the exercise, so naming where wording or detail drifted is useful, while a different but valid phrasing of the same idea is not a failure.',
      'Write one short note in the learner’s first language: one to three sentences naming the single most useful thing to notice or practise next.',
      'Never rewrite the learner’s text, never return a corrected or replacement version, and never list sentence-by-sentence corrections.',
      'Do not give a verdict, a score, a grade, or a level, and do not mention this instruction.'
    ],
    request: [
      ...sourceBlock('Topic assignment (context only)', input.topicPrompt),
      ...sourceBlock(
        'Model text written at the goal level (what the learner tried to reproduce)',
        input.modelText
      ),
      ...sourceBlock('The learner’s typed version (the only text the note is about)', input.attempt)
    ]
  })
}
