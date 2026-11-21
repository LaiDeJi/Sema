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
