import type { DiscussionMessage } from './discussion'
import { estimatedLevelLabel } from './feedback'
import { frameworkById, type LevelRef } from './levels'
import {
  LANGUAGE_IDS,
  TARGET_UNIT_LABELS,
  VARIETY_IDS,
  defaultVarietyFor,
  languageById,
  varietyById,
  type LanguageId,
  type TargetUnit,
  type VarietyId
} from './languages'
import { scenarioById } from './scenarios'
import type { TopicBasisScenario, TopicRefinement, TopicSlotPlan } from './topics'

export interface FeedbackPromptInput {
  text: string
  /** First language — every explanation and category is written in it. */
  l1: string
  /** The language being practiced. */
  targetLanguage: string
  /**
   * The profile's written variety, e.g. `en-GB` (ADR-0001). Optional: absent
   * means the language's default variety, so older profiles review the same way.
   */
  targetVariety?: string
  /** The profile's framework-scoped level, e.g. `{ framework: 'hsk', level: '5' }`. */
  level: LevelRef
  scenarios: string[]
}

export interface PriorFeedbackIssue {
  id: string
  quote: string
  category: string
  suggestedFix: string
  explanationL1: string
}

export interface RevisionPromptInput extends FeedbackPromptInput {
  /** Every issue from the latest correctness report, newest report order. */
  priorIssues: readonly PriorFeedbackIssue[]
  /** The prior reviewed text, context only; quotes still come from `text`. */
  previousText?: string
}

export interface RefinementPromptInput {
  text: string
  /** First language — every teaching note is written in it. */
  l1: string
  targetLanguage: string
  targetVariety?: string
  /** The learner's self-selected goal level, never an estimated level. */
  level: LevelRef
  scenarios: string[]
}

export interface TopicPromptInput {
  l1: string
  targetLanguage: string
  level: LevelRef
  scenarios: string[]
  /** Top journal categories, used to lean new topics toward past weaknesses. */
  weakCategories: string[]
}

/**
 * Prompts name the language the way the learner sees it, e.g.
 * `English` or `Chinese (Simplified) (简体中文)`, never a bare BCP-47 tag.
 */
function languageName(id: string): string {
  if (!(LANGUAGE_IDS as readonly string[]).includes(id)) return id
  const language = languageById(id as LanguageId)
  return language.englishName === language.endonym
    ? language.englishName
    : `${language.englishName} (${language.endonym})`
}

/**
 * The variety named for the reviewer: the stored one when it belongs to the
 * target language, else that language's default. Languages without a curated
 * variety list contribute nothing.
 */
function varietyName(targetLanguage: string, targetVariety?: string): string | null {
  if (!(LANGUAGE_IDS as readonly string[]).includes(targetLanguage)) return null
  const language = targetLanguage as LanguageId
  if (targetVariety !== undefined && (VARIETY_IDS as readonly string[]).includes(targetVariety)) {
    const variety = varietyById(targetVariety as VarietyId)
    if (variety.language === language) return variety.englishName
  }
  return defaultVarietyFor(language)?.englishName ?? null
}

function frameworkLevel(level: LevelRef): string {
  return estimatedLevelLabel(level, 'en')
}

/**
 * Prompt templates live in packages/shared so they stay portable.
 * Explanations and categories are written in the user's L1 and generated per
 * language pair — never an English-grammar taxonomy. Categories use the L1
 * script; only the framework names and level codes stay in their own form.
 */
function correctnessSystem(input: FeedbackPromptInput): string[] {
  const framework = frameworkById(input.level.framework)
  const codes = framework.levels.map((level) => level.code).join(', ')
  const variety = varietyName(input.targetLanguage, input.targetVariety)

  return [
    'You are a patient language tutor checking one piece of writing for clear errors.',
    `The learner's first language is ${languageName(input.l1)}; they write in ${languageName(input.targetLanguage)} at ${frameworkLevel(input.level)}.`,
    ...(variety
      ? [
          `The learner writes ${variety}: treat its spelling and punctuation conventions as correct, and when the text mixes in another variety, report that as an ordinary issue with a short explanation in ${languageName(input.l1)}.`
        ]
      : []),
    'Report only clear errors: misspellings, grammar mistakes, punctuation mistakes, and word choices that change the meaning.',
    'Do not report optional style, tone, or wording preferences. A sentence that is already correct but could sound more natural is not an issue here; goal-level refinement is the separate mode for that.',
    'If the text has no clear error, return an empty issues array. Completion means no open correctness issues, not that the essay could not be improved.',
    `Write every category name, explanation, and summary in ${languageName(input.l1)}.`,
    'That language name is metadata, never content: never output a language name by itself. Write a real, useful sentence that explains the correction.',
    'Every summary, category, and explanation must be real learner-facing prose. Never output a bare test word, a single letter, a placeholder, an example value, a field name, a JSON key, or a note about the schema, the fields, or these instructions (for example `test`, `x`, `summaryL1`, `explanationL1`, or `请确认字段名`).',
    'Do not ask for confirmation and do not describe the output format; write the review itself. A real sentence may mention a test, a letter, or a field name and is still valid.',
    'Return structured feedback only: each issue quotes the exact words to change, names their 1-based occurrence in the text, gives a short suggested fix, and one explanation.',
    'For every issue, quote must be an exact substring of the text. occurrence is 1 for the first identical quote, 2 for the second, and so on. Main locates the quote; do not count positions.',
    'Keep each quote inside one sentence. Do not rewrite or replace the text wholesale; each issue covers only the words that need changing. Do not return a corrected version of the essay.',
    `The summary must stay under 200 characters. For estimatedLevel, return exactly one of these codes: ${codes}.`,
    'The estimatedLevel is informational only; it never replaces the level the learner chose.'
  ]
}

export function buildFeedbackMessages(input: FeedbackPromptInput): {
  system: string
  prompt: string
} {
  const prompt = [
    `Scenarios: ${input.scenarios.join(', ') || 'general writing'}.`,
    'Text to review (the only text; quote from it exactly):',
    '"""',
    input.text,
    '"""'
  ].join('\n')

  return { system: correctnessSystem(input).join(' '), prompt }
}

/**
 * A changed draft is checked against the latest correctness report. The model
 * must account for every prior issue exactly once while keeping the same
 * clear-errors-only scope: no optional wording.
 */
export function buildRevisionFeedbackMessages(input: RevisionPromptInput): {
  system: string
  prompt: string
} {
  const system = [
    ...correctnessSystem(input),
    'This is a revision check against the previous review, not a fresh review.',
    'Every prior issue id must be addressed exactly once: put it in resolvedIssueIds when the new text no longer has that error, or quote the current words and set priorIssueId when the error remains.',
    'When a prior issue remains, quote only the current words that still need changing and give the current fix and explanation. Do not copy a prior quote that no longer exists in the new text.',
    'Report new clear errors with no priorIssueId. Do not invent issues, and do not re-report an optional wording preference as a correctness error.',
    'Return resolvedIssueIds, issues, summaryL1, and estimatedLevel.'
  ].join(' ')

  const priorLines = input.priorIssues.length
    ? input.priorIssues.map(
        (issue) =>
          `- id: ${issue.id} | category: ${issue.category} | quote: ${JSON.stringify(issue.quote)} | suggested fix: ${JSON.stringify(issue.suggestedFix)}`
      )
    : ['- none; this is the first review of a changed draft.']

  const prompt = [
    `Scenarios: ${input.scenarios.join(', ') || 'general writing'}.`,
    'Previous correctness report (ids belong to the previous version; use them only for accounting):',
    ...priorLines,
    ...(input.previousText !== undefined
      ? [
          'Previous reviewed text (context only; never quote from it):',
          '"""',
          input.previousText,
          '"""'
        ]
      : []),
    'New text to review (the only text; quote from it exactly):',
    '"""',
    input.text,
    '"""'
  ].join('\n')

  return { system, prompt }
}

/**
 * Mode 2 writes one complete goal-level model text. The goal is the learner's
 * own selected level, never the model's estimate. The result is a copyable
 * suggestion: the app never applies it, and no issue list is returned.
 */
export function buildRefinementMessages(input: RefinementPromptInput): {
  system: string
  prompt: string
} {
  const variety = varietyName(input.targetLanguage, input.targetVariety)
  const system = [
    'You produce one complete model text for a language learner at their chosen goal level.',
    `The learner's first language is ${languageName(input.l1)}; they write in ${languageName(input.targetLanguage)}. The goal level is ${frameworkLevel(input.level)}, selected by the learner.`,
    ...(variety ? [`Use ${variety} spelling and punctuation consistently throughout.`] : []),
    'Keep the learner’s meaning, facts, stance, and voice. Do not add new facts, opinions, examples, or a different story. Do not turn the text into a different essay.',
    'Improve grammar, clarity, naturalness, and level-appropriate wording so the result reads as a complete model of what this draft can become at the goal level.',
    'Do not mention the estimated level, a score, a grade, or this instruction. Never say you changed the learner’s text; the app never applies your version and only shows it as a copyable suggestion.',
    `Return refinedText as the complete essay in ${languageName(input.targetLanguage)} and 3 to 5 teaching notes in ${languageName(input.l1)}.`,
    'Each teaching note names one concrete change or pattern from this draft and explains why it matters at the goal level. No generic praise and no note about the output format.',
    'Never output an issues array, a corrected-span list, or a sentence-by-sentence error report.'
  ].join(' ')

  const prompt = [
    `Scenarios: ${input.scenarios.join(', ') || 'general writing'}.`,
    `Goal level: ${frameworkLevel(input.level)} (the learner's own selection, not an estimate).`,
    'Original draft (the only source; preserve its meaning, facts, and voice):',
    '"""',
    input.text,
    '"""'
  ].join('\n')

  return { system, prompt }
}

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
export function buildIssueDiscussionMessages(input: IssueDiscussionPromptInput): {
  system: string
  prompt: string
} {
  const system = [
    'You answer one follow-up question about a single issue in a language learner’s writing.',
    `The learner's first language is ${languageName(input.l1)}; they write in ${languageName(input.targetLanguage)} at ${frameworkLevel(input.level)}.`,
    `Write the whole answer in ${languageName(input.l1)}.`,
    'Explain the issue clearly and answer the question directly; short examples in the target language are allowed when they help.',
    'This is explanatory only: never rewrite the learner’s text, never produce a replacement paragraph, and never claim that anything was changed.',
    'Use only the reviewed text, the issue details, and the earlier conversation below. If the question is outside that scope, say so briefly and return to this issue.'
  ].join(' ')

  const lines = [
    'Reviewed text (immutable; do not rewrite it):',
    '"""',
    input.text,
    '"""',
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

  lines.push("Learner's new question (answer this exact question):", '"""', input.question, '"""')

  return { system, prompt: lines.join('\n') }
}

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
export function buildDrillGenerationMessages(input: DrillGenerationPromptInput): {
  system: string
  prompt: string
} {
  const system = [
    "You write short instructions for a rewrite drill built from the learner's own past sentences.",
    `The learner's first language is ${languageName(input.l1)}; they are practicing ${languageName(input.targetLanguage)} at ${frameworkLevel(input.level)}.`,
    `Write every instruction in ${languageName(input.l1)}, in one or two short sentences.`,
    'Return one short instruction per selected exercise, addressed by its id.',
    'One exercise has exactly one underlined target span; the instruction names what to check there and nothing else.',
    'Never state or include the fix, a replacement word, a corrected form, or the corrected sentence in the instruction.',
    'Never rewrite the sentence and never correct it; the learner edits the underlined span.',
    'Ignore other errors in the sentence: they are out of scope for this exercise.'
  ].join(' ')

  const prompt = [
    'Exercises (the only source of ids and sentences; quote them exactly as shown):',
    ...input.exercises.map((exercise, index) =>
      [
        `${index + 1}. id: ${exercise.sourceEventId}`,
        `   category: ${exercise.category}`,
        `   sentence with the target span marked [[[...]]]: ${markedSentence(
          exercise.sentence,
          exercise.targetStart,
          exercise.targetEnd
        )}`
      ].join('\n')
    )
  ].join('\n')

  return { system, prompt }
}

/**
 * Judging checks exactly two things: the answer keeps the original meaning and
 * the underlined span is corrected. Other errors do not count, the stored fix
 * is a reference rather than a required string, and the output is an L1 note —
 * never a rewrite the app could apply.
 */
export function buildDrillJudgeMessages(input: DrillJudgePromptInput): {
  system: string
  prompt: string
} {
  const system = [
    'You judge one rewrite exercise.',
    `The learner's first language is ${languageName(input.l1)}; they are practicing ${languageName(input.targetLanguage)} at ${frameworkLevel(input.level)}.`,
    'Judge exactly two things: the answer keeps the original meaning, and the underlined target span is corrected.',
    'Other errors or issues in the sentence do not count; never ask for more than the target span.',
    'The suggested fix from the original review is a reference only; the answer need not match it word for word.',
    'Choose one verdict: solved when both criteria hold, partial when the span is improved but not corrected or the meaning is intact with a remaining problem in the span, offTarget when the meaning changed.',
    `Write the note in ${languageName(input.l1)}, in one or two short sentences, explaining the verdict.`,
    'Never rewrite the whole sentence and never return a replacement text to apply.'
  ].join(' ')

  const prompt = [
    `Category: ${input.category}`,
    `Original sentence with the target span marked [[[...]]]: ${markedSentence(
      input.sentence,
      input.targetStart,
      input.targetEnd
    )}`,
    `Suggested fix from the original review (reference only): ${input.suggestedFix}`,
    "The learner's answer (the only text to assess):",
    '"""',
    input.answer,
    '"""'
  ].join('\n')

  return { system, prompt }
}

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
export function buildSecondOpinionMessages(input: SecondOpinionPromptInput): {
  system: string
  prompt: string
} {
  const system = [
    'You give a second opinion on one marked span in one sentence written by a language learner.',
    `The learner's first language is ${languageName(input.l1)}.`,
    'Decide only whether the marked span is actually an error in this sentence.',
    'Set agrees to true when it is NOT an error (a false positive); set agrees to false when it is an error.',
    `When you disagree, write one short reason in ${languageName(input.l1)}, under 120 characters. Leave the reason empty when you agree.`,
    'Do not rewrite the sentence, do not add other issues, and do not comment on anything outside the marked span.'
  ].join(' ')

  const prompt = [
    'Sentence:',
    input.sentence,
    `Marked span: "${input.target}"`,
    'Is the marked span an error?'
  ].join('\n')

  return { system, prompt }
}

export function buildTopicMessages(input: TopicPromptInput): { system: string; prompt: string } {
  const system = [
    'You generate short writing-practice prompts.',
    `The learner's first language is ${languageName(input.l1)}; the practice language is ${languageName(input.targetLanguage)} at ${frameworkLevel(input.level)}.`,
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

/**
 * The batch prompt (docs/design/topics.md). Main owns the row plan, so the
 * model fills slots instead of choosing its own scenario spread; the renderer
 * never sends profile data, stats, or the learner's sentences.
 */
export function buildTopicBatchMessages(input: TopicBatchPromptInput): {
  system: string
  prompt: string
} {
  const categories = input.topCategories
    .map((entry) => `${entry.category} (${entry.count})`)
    .join(', ')
  const variety = varietyName(input.targetLanguage, input.targetVariety)

  const system = [
    'You write short writing-practice briefs for one language learner.',
    `The learner's first language is ${languageName(input.l1)}; they practice ${languageName(input.targetLanguage)} at ${frameworkLevel(input.level)}. Each brief targets ${input.targetWords} ${unitName(input.unit, input.targetWords)}.`,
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
  ].join(' ')

  const lines: string[] = []
  lines.push(
    `Level: ${frameworkLevel(input.level)}; target: ${input.targetWords} ${unitName(input.unit, input.targetWords)} per brief.`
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
      `Refinement request (follow it; it carries its own form): ${JSON.stringify(input.refinement.text)}`
    )
  } else if (input.refinement?.kind === 'scenario') {
    lines.push(
      `Refinement: every row is pinned to ${scenarioText({ kind: 'preset', id: input.refinement.scenarioId })}.`
    )
  } else if (input.refinement?.kind === 'customScenario') {
    lines.push(`Refinement: every row is pinned to ${input.refinement.text}.`)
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

  return { system, prompt: lines.join('\n') }
}
