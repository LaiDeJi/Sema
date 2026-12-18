import { countWritingUnits } from './documents'
import { quotedFragments, searchable } from './improvement-quotes'
import type { TargetUnit } from './languages'

/**
 * Conservative completeness checks for a goal-level improvement (docs/design/
 * feedback-studio.md). An improvement is a complete model of the draft, not a
 * summary: it must keep the draft's scale, and its teaching notes may not
 * invent quoted text. Paragraph arrangement may change freely, because a
 * model essay may combine or split paragraphs more naturally. The checks
 * deliberately sit far from normal editing so they reject obvious collapse
 * without policing style.
 *
 * A quote failure is not a broken model text: the answer and its good notes are
 * still useful, so only the offending note is dropped. Collapse, target length,
 * and placeholder fields stay fatal because they question the text itself.
 */
export interface ImprovementAssessmentInput {
  sourceText: string
  improvedText: string
  notesL1: readonly string[]
  unit: TargetUnit
}

export interface ImprovementDroppedNote {
  /** Zero-based index in the submitted notesL1 array. */
  index: number
  /** Stable field-like reason for logs and tests; never learner-facing prose. */
  reason: string
}

export interface ImprovementAssessment {
  /** True when no fatal reason rejects the model text itself. */
  complete: boolean
  /** Fatal field-like reasons for logs and tests; never learner-facing prose. */
  reasons: string[]
  /** Notes to omit from the stored version; they never make the text fatal. */
  droppedNotes: ImprovementDroppedNote[]
}

/** Below this source size, a short output may be legitimate editing. */
export const IMPROVEMENT_COLLAPSE_MIN_SOURCE_UNITS = 40
/** A complete model may shorten, but not to less than two-fifths of the draft. */
export const IMPROVEMENT_MIN_LENGTH_RATIO = 0.4
/** A complete model may expand, but not beyond three times the draft. */
export const IMPROVEMENT_MAX_LENGTH_RATIO = 3

/** Only substantial quoted phrases are checked; short L1 grammar terms pass. */
const MIN_QUOTED_FRAGMENT_CHARS = 8

/** Keep failure evidence small: five numbers and script tags are enough. */
export const MAX_DROPPED_NOTE_EVIDENCE = 5

function missingQuotedFragments(note: string, source: string, improved: string): string[] {
  return quotedFragments(note, {
    maxChars: 120,
    minNonSpaceChars: MIN_QUOTED_FRAGMENT_CHARS
  }).filter((fragment) => !improved.includes(fragment) && !source.includes(fragment))
}

export type QuoteScript = 'han' | 'latin' | 'mixed'

/**
 * Content-free diagnostics for one dropped note (docs/design/llm-call-states.md:
 * "unrepresentable means unleakable"). The log carries only the quoted
 * fragment's dominant script and an approximate similarity ratio; never the
 * note, the fragment, or the draft.
 */
export interface ImprovementNoteEvidence {
  index: number
  /** Han on an English draft proves translation inside the quote. */
  script: QuoteScript
  /** Best local similarity to the draft or the model text, 0–1, two decimals. */
  similarity: number
}

const WORD_OR_HAN = /[\p{Script=Han}]|[\p{L}\p{N}]+/gu

function tokens(value: string): string[] {
  return value.toLowerCase().match(WORD_OR_HAN) ?? []
}

function scriptOf(value: string): QuoteScript {
  let han = 0
  let latin = 0
  for (const character of value) {
    if (/\p{Script=Han}/u.test(character)) han += 1
    else if (/\p{Script=Latin}/u.test(character)) latin += 1
  }
  if (han > 0 && latin > 0) return 'mixed'
  if (han > 0) return 'han'
  if (latin > 0) return 'latin'
  return 'mixed'
}

function ngramCounts(values: readonly string[], size: 1 | 2): Map<string, number> {
  const counts = new Map<string, number>()
  if (values.length < size) return counts
  for (let index = 0; index <= values.length - size; index += 1) {
    const key = size === 1 ? values[index]! : `${values[index]}\u0000${values[index + 1]}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

function dice(wanted: Map<string, number>, seen: Map<string, number>): number {
  let wantedCount = 0
  for (const count of wanted.values()) wantedCount += count
  let seenCount = 0
  let shared = 0
  for (const [key, count] of seen) {
    seenCount += count
    const wantedCountForKey = wanted.get(key)
    if (wantedCountForKey !== undefined) shared += Math.min(wantedCountForKey, count)
  }
  const total = wantedCount + seenCount
  return total === 0 ? 0 : (2 * shared) / total
}

/**
 * Approximate local similarity: the best blend of token unigram and bigram
 * Dice coefficients over a window the size of the quoted fragment. It is
 * deliberately dependency-free; a near-verbatim paraphrase scores high, an
 * unrelated invention low, and a translated quote against target-language
 * prose scores near zero.
 */
function bestWindowSimilarity(fragment: readonly string[], text: readonly string[]): number {
  if (fragment.length === 0 || text.length === 0) return 0
  const wantedUnigrams = ngramCounts(fragment, 1)
  const wantedBigrams = ngramCounts(fragment, 2)
  const windowSize = fragment.length
  const lastStart = Math.max(0, text.length - windowSize)

  let best = 0
  for (let start = 0; start <= lastStart; start += 1) {
    const window = text.slice(start, start + windowSize)
    const score =
      (dice(wantedUnigrams, ngramCounts(window, 1)) + dice(wantedBigrams, ngramCounts(window, 2))) /
      2
    if (score > best) best = score
  }
  return best
}

function rounded(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * One dropped note's content-free evidence. Returns null when every substantial
 * quoted fragment really exists in the draft or the model text.
 */
export function droppedNoteEvidence(
  index: number,
  note: string,
  sourceText: string,
  improvedText: string
): ImprovementNoteEvidence | null {
  const source = searchable(sourceText)
  const improved = searchable(improvedText)
  const fragment = missingQuotedFragments(note, source, improved)[0]
  if (fragment === undefined) return null

  const sourceSimilarity = bestWindowSimilarity(tokens(fragment), tokens(source))
  const improvedSimilarity = bestWindowSimilarity(tokens(fragment), tokens(improved))
  return {
    index,
    script: scriptOf(fragment),
    similarity: rounded(Math.max(sourceSimilarity, improvedSimilarity))
  }
}

/**
 * Both the run controller and the settle path call this, so a caller cannot
 * bypass the guard and write an incomplete improvement to a document.
 */
export function assessImprovement(input: ImprovementAssessmentInput): ImprovementAssessment {
  const reasons: string[] = []
  const droppedNotes: ImprovementDroppedNote[] = []
  const sourceUnits = countWritingUnits(input.sourceText, input.unit)
  const outputUnits = countWritingUnits(input.improvedText, input.unit)

  if (
    sourceUnits >= IMPROVEMENT_COLLAPSE_MIN_SOURCE_UNITS &&
    outputUnits < sourceUnits * IMPROVEMENT_MIN_LENGTH_RATIO
  ) {
    reasons.push('source-output-collapse')
  }

  if (sourceUnits > 0 && outputUnits > sourceUnits * IMPROVEMENT_MAX_LENGTH_RATIO) {
    reasons.push('target-length')
  }

  const improved = searchable(input.improvedText)
  const source = searchable(input.sourceText)
  input.notesL1.forEach((note, index) => {
    if (missingQuotedFragments(note, source, improved).length > 0) {
      droppedNotes.push({ index, reason: `notesL1.${index}.quote-not-found` })
    }
  })

  return { complete: reasons.length === 0, reasons, droppedNotes }
}
