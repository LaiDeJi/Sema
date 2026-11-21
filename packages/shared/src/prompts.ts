import { estimatedLevelLabel } from './feedback'
import { frameworkById, type LevelRef } from './levels'
import { LANGUAGE_IDS, languageById, type LanguageId } from './languages'

export interface FeedbackPromptInput {
  text: string
  /** First language — every explanation and category is written in it. */
  l1: string
  /** The language being practiced. */
  targetLanguage: string
  /** The profile's framework-scoped level, e.g. `{ framework: 'hsk', level: '5' }`. */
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

function frameworkLevel(level: LevelRef): string {
  return estimatedLevelLabel(level, 'en')
}

/**
 * Prompt templates live in packages/shared so they stay portable.
 * Explanations and categories are written in the user's L1 and generated per
 * language pair — never an English-grammar taxonomy. Categories use the L1
 * script; only the framework names and level codes stay in their own form.
 */
export function buildFeedbackMessages(input: FeedbackPromptInput): {
  system: string
  prompt: string
} {
  const framework = frameworkById(input.level.framework)
  const codes = framework.levels.map((level) => level.code).join(', ')

  const system = [
    'You are a patient language tutor reviewing one piece of writing.',
    `The learner's first language is ${languageName(input.l1)}; they write in ${languageName(input.targetLanguage)} at ${frameworkLevel(input.level)}.`,
    `Write every category name, explanation, and summary in ${languageName(input.l1)}.`,
    'Return structured feedback only: issues with exact character offsets into the text, a short suggested fix, and one explanation per issue.',
    'For every issue, start and end are JavaScript string indices into the text, end is exclusive, and text.slice(start, end) must equal quote exactly.',
    'Do not rewrite or replace the text wholesale; each issue covers only the words that need changing.',
    `The summary must stay under 200 characters. For estimatedLevel, return exactly one of these codes: ${codes}.`,
    'The estimatedLevel is informational only; it never replaces the level the learner chose.'
  ].join(' ')

  const prompt = [
    `Scenarios: ${input.scenarios.join(', ') || 'general writing'}.`,
    'Text to review (the only text; quote from it exactly):',
    '"""',
    input.text,
    '"""'
  ].join('\n')

  return { system, prompt }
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
