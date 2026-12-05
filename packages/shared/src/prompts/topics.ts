import type { LevelRef } from '../levels'
import { TARGET_UNIT_LABELS, type TargetUnit } from '../languages'
import { scenarioById } from '../scenarios'
import type { TopicBasisScenario, TopicRefinement, TopicSlotPlan } from '../topics'
import { composePrompt, sourceBlock, type PromptMessages } from './contract'
import { varietyName } from './naming'

export interface TopicPromptInput {
  l1: string
  targetLanguage: string
  level: LevelRef
  scenarios: string[]
  /** Top journal categories, used to lean new topics toward past weaknesses. */
  weakCategories: string[]
}

export interface TopicBatchPromptInput {
  l1: string
  targetLanguage: string
  /** The resolved written variety, e.g. `en-GB`; absent for uncurated languages. */
  targetVariety?: string
  level: LevelRef
  /** Sema's suggested practice minimum: B1 100, A2 50, HSK 3 60. */
  targetWords: number
  unit: TargetUnit
  /** The profile's scenarios in settings order. */
  scenarios: readonly TopicBasisScenario[]
  /** One slot per returned candidate, in display order. */
  slots: readonly TopicSlotPlan[]
  /** The canonical 8-week top categories, highest count first. */
  topCategories: readonly { category: string; count: number }[]
  usedTopicCount: number
  /** Recent practice-document topic titles, used only as "do not repeat". */
  avoidTitles: readonly string[]
  /** Prompts visible in the current batch; main resolves them from the keys. */
  excludePrompts: readonly string[]
  refinement: TopicRefinement | null
  journalEmpty: boolean
}

function scenarioText(scenario: TopicBasisScenario): string {
  return scenario.kind === 'preset' ? scenarioById(scenario.id).label.en : scenario.text
}

function unitName(unit: TargetUnit, count: number): string {
  const label = TARGET_UNIT_LABELS[unit].en
  return count === 1 ? label : `${label}s`
}

export function buildTopicMessages(input: TopicPromptInput): PromptMessages {
  return composePrompt({
    feature: 'topics',
    learner: input,
    task: 'Generate short writing-practice prompts.',
    requirements: [
      'Write the topic prompt in the target language, with a short gloss in the learner’s first language.',
      'Keep prompts concrete and personal, not exam-like.'
    ],
    request: [
      `Scenarios to draw from: ${input.scenarios.join(', ') || 'daily life'}.`,
      input.weakCategories.length
        ? `Past mistakes cluster around: ${input.weakCategories.join(', ')}. Shape the topic so those structures come up naturally.`
        : 'No journal data yet; pick a topic a learner at this level will enjoy.'
    ]
  })
}

/**
 * The batch prompt (docs/design/topics.md). Main owns the row plan, so the
 * model fills slots instead of choosing its own scenario spread; the renderer
 * never sends profile data, stats, or the learner's sentences.
 */
export function buildTopicBatchMessages(input: TopicBatchPromptInput): PromptMessages {
  const categories = input.topCategories
    .map((entry) => `${entry.category} (${entry.count})`)
    .join(', ')
  const variety = varietyName(input.targetLanguage, input.targetVariety)

  const lines: string[] = []
  lines.push(
    `Level: ${input.level.framework.toUpperCase()} ${input.level.level}; learner practice target: ${input.targetWords} ${unitName(input.unit, input.targetWords)}.`
  )
  lines.push(
    `Profile scenarios: ${
      input.scenarios.length > 0 ? input.scenarios.map(scenarioText).join(' / ') : 'none selected'
    }.`
  )
  lines.push(
    input.journalEmpty
      ? 'Last 8 weeks: the journal is empty.'
      : `Last 8 weeks top categories, highest count first: ${categories}.`
  )
  lines.push('Rows (one candidate per row, in this order):')
  input.slots.forEach((slot, index) => {
    const scenario = slot.scenario ? scenarioText(slot.scenario) : 'none assigned; infer the form'
    const focus = slot.focusCategory
      ? `${slot.focusCategory} (${input.topCategories.find((entry) => entry.category === slot.focusCategory)?.count ?? 0} journal entries)`
      : 'none; do not force one'
    lines.push(`${index + 1}. Scenario: ${scenario}. Focus category: ${focus}.`)
  })

  if (input.refinement?.kind === 'request') {
    lines.push(
      ...sourceBlock(
        'Refinement request (follow it; it carries its own form)',
        input.refinement.text
      )
    )
  } else if (input.refinement?.kind === 'scenario') {
    lines.push(
      `Refinement: every row is pinned to ${scenarioText({ kind: 'preset', id: input.refinement.scenarioId })}.`
    )
  } else if (input.refinement?.kind === 'customScenario') {
    lines.push(
      ...sourceBlock('Refinement: every row is pinned to this scenario', input.refinement.text)
    )
  }

  if (input.excludePrompts.length > 0) {
    lines.push('Briefs already visible or already used (do not repeat or paraphrase):')
    for (const prompt of input.excludePrompts) lines.push(`- ${JSON.stringify(prompt)}`)
  }

  if (input.usedTopicCount > 0) {
    lines.push(
      `Topic titles already used by the learner's practice documents (${input.usedTopicCount} total; do not repeat or paraphrase):`
    )
    if (input.avoidTitles.length > 0) {
      lines.push(`- ${input.avoidTitles.map((title) => JSON.stringify(title)).join('\n- ')}`)
    }
  }

  return composePrompt({
    feature: 'topics',
    learner: {
      l1: input.l1,
      targetLanguage: input.targetLanguage,
      targetVariety: input.targetVariety,
      level: input.level,
      scenarios: input.scenarios.map(scenarioText)
    },
    task: 'Write short writing-practice briefs for one language learner.',
    requirements: [
      input.unit === undefined
        ? ''
        : `The learner writes ${input.targetWords} ${unitName(input.unit, input.targetWords)}; that is the practice target, not the brief's length.`,
      // A word budget does not translate to character-counted targets (CJK):
      // 900 characters would dwarf an HSK 3 / JLPT N3 brief. Both stay well
      // under TOPIC_PROMPT_MAX so a nervous cut cannot land on the cap.
      input.unit === 'word'
        ? 'Keep each brief under about 150 words (roughly 900 characters); aim for a tight brief, not a long description.'
        : 'Keep each brief under about 400 characters; aim for a tight brief, not a long description.',
      ...(variety
        ? [
            `The learner writes ${variety}. Use its spelling and punctuation conventions consistently in every title, prompt, and starter.text; do not mix in another variety.`
          ]
        : []),
      "Write each title and prompt in the target language. Write whyL1 in the learner's first language.",
      "Write starter.text as one natural example opening sentence for that specific topic, in the target language, and starter.glossL1 as its meaning in the learner's first language. It should show how the learner could begin the brief, at their level. The example is read-only and is never inserted into the learner's document.",
      'Fill the scenario and focus category assigned to each row. If a row names no scenario, choose the form that best fits the refinement; if it names no focus category, do not force a grammar point.',
      "A focus category is an exact name from the learner's own mistake journal. Shape the brief so that structure appears naturally, but never mention the journal, mistakes, corrections, or the learner's sentences.",
      "You do not see the learner's writing; never ask for it, quote it, or claim to have read it.",
      input.journalEmpty
        ? "The journal is empty. Do not name a mistake category; base the why line on the learner's level and the scenario."
        : 'Use the focus categories in the exact order and wording given; never translate or rename them.',
      'Return one JSON object with a candidates array: exactly one candidate per row, in the same order, each with title, prompt, whyL1, and a required starter { text, glossL1 }.',
      'Never repeat or paraphrase a brief or title listed as already visible or already used.'
    ].filter((line) => line.length > 0),
    request: lines
  })
}
