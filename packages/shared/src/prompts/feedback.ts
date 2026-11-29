import { FEEDBACK_SUMMARY_MAX_CHARS } from '../feedback'
import { frameworkById, type LevelRef } from '../levels'
import { TARGET_UNIT_LABELS, type TargetUnit } from '../languages'
import { composePrompt, sourceBlock, type PromptMessages } from './contract'
import { varietyName } from './naming'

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
  /** The document's practice target, context only. */
  targetWords?: number
  unit?: TargetUnit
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

function unitLabel(unit: TargetUnit, count: number): string {
  const label = TARGET_UNIT_LABELS[unit].en
  return count === 1 ? label : `${label}s`
}

function lengthContext(input: FeedbackPromptInput): string[] {
  if (input.targetWords === undefined || input.unit === undefined) return []
  return [`Practice target: ${input.targetWords} ${unitLabel(input.unit, input.targetWords)}.`]
}

function correctnessTask(input: FeedbackPromptInput): {
  task: string
  requirements: string[]
} {
  const framework = frameworkById(input.level.framework)
  const codes = framework.levels.map((level) => level.code).join(', ')
  const variety = varietyName(input.targetLanguage, input.targetVariety)

  return {
    task: 'Check one piece of writing for clear errors only.',
    requirements: [
      ...(variety
        ? [
            `The learner writes ${variety}: treat its spelling and punctuation conventions as correct. When the text mixes in another variety, report that as an ordinary issue with a short explanation in the learner’s first language.`
          ]
        : []),
      'Report only clear errors: misspellings, grammar mistakes, punctuation mistakes, and word choices that change the meaning.',
      'Do not report optional style, tone, or wording preferences. A sentence that is already correct but could sound more natural is not an issue here; goal-level refinement is the separate mode for that.',
      'If the text has no clear error, return an empty issues array. Completion means no open correctness issues, not that the essay could not be improved.',
      'Write every category name, explanation, and summary in the learner’s first language.',
      'Return structured feedback only: each issue quotes the exact words to change, names their 1-based occurrence in the text, gives a short suggested fix, and one explanation.',
      'Any suggested fix must preserve the learner’s intended meaning, facts, stance, and voice, and must not add new material.',
      'For every issue, quote must be an exact substring of the text. occurrence is 1 for the first identical quote, 2 for the second, and so on. Main locates the quote; do not count positions.',
      'Keep each quote inside one sentence. Do not rewrite or replace the text wholesale; each issue covers only the words that need changing. Do not return a corrected version of the essay.',
      `The summary must stay under ${FEEDBACK_SUMMARY_MAX_CHARS} characters. For estimatedLevel, return exactly one of these codes: ${codes}.`,
      'The estimatedLevel is informational only; it never replaces the level the learner chose.'
    ]
  }
}

function learnerScenarios(input: FeedbackPromptInput): string[] {
  return [`Scenarios: ${input.scenarios.join(', ') || 'general writing'}.`]
}

export function buildFeedbackMessages(input: FeedbackPromptInput): PromptMessages {
  const feature = correctnessTask(input)
  return composePrompt({
    feature: 'feedback',
    learner: input,
    task: feature.task,
    requirements: feature.requirements,
    request: [
      ...learnerScenarios(input),
      ...lengthContext(input),
      ...sourceBlock('Text to review', input.text)
    ]
  })
}

/**
 * A changed draft is checked against the latest correctness report. The model
 * must account for every prior issue exactly once while keeping the same
 * clear-errors-only scope: no optional wording.
 */
export function buildRevisionFeedbackMessages(input: RevisionPromptInput): PromptMessages {
  const feature = correctnessTask(input)
  const priorLines = input.priorIssues.length
    ? input.priorIssues.map(
        (issue) =>
          `- id: ${issue.id} | category: ${issue.category} | quote: ${JSON.stringify(issue.quote)} | suggested fix: ${JSON.stringify(issue.suggestedFix)}`
      )
    : ['- none; this is the first review of a changed draft.']

  const request = [
    ...learnerScenarios(input),
    ...lengthContext(input),
    'Previous correctness report (ids belong to the previous version; use them only for accounting):',
    ...priorLines,
    ...(input.previousText !== undefined
      ? sourceBlock(
          'Previous reviewed text (context only; never quote from it)',
          input.previousText
        )
      : []),
    ...sourceBlock('New text to review', input.text)
  ]

  return composePrompt({
    feature: 'revision',
    learner: input,
    task: feature.task,
    requirements: [
      ...feature.requirements,
      'This is a revision check against the previous review, not a fresh review.',
      'Every prior issue id must be addressed exactly once: put it in resolvedIssueIds when the new text no longer has that error, or quote the current words and set priorIssueId when the error remains.',
      'If a prior issue’s exact quote no longer occurs anywhere in the new text, treat it as resolved and put its id in resolvedIssueIds. An omission is not allowed when the prior quote still occurs.',
      'When a prior issue remains, quote only the current words that still need changing and give the current fix and explanation. If the same issue is re-quoted without priorIssueId, main keeps the prior id; still prefer setting priorIssueId.',
      'Report new clear errors with no priorIssueId. Do not invent issues, and do not re-report an optional wording preference as a correctness error.',
      'If the new text fixes every prior issue and has no new clear errors, return an empty issues array, list every prior id in resolvedIssueIds, and write a summary that says this check found no new errors.',
      'Return resolvedIssueIds, issues, summaryL1, and estimatedLevel.'
    ],
    request
  })
}
