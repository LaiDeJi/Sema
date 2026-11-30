import { countWritingUnits } from './documents'
import type { TargetUnit } from './languages'

/**
 * Conservative completeness checks for a goal-level improvement (docs/design/
 * feedback-studio.md). An improvement is a complete model of the draft, not a
 * summary: it must keep the draft's scale, and its teaching notes may not
 * invent quoted text. Paragraph arrangement may change freely, because a
 * model essay may combine or split paragraphs more naturally. The checks
 * deliberately sit far from normal editing so they reject obvious collapse
 * without policing style.
 */
export interface ImprovementAssessmentInput {
  sourceText: string
  improvedText: string
  notesL1: readonly string[]
  unit: TargetUnit
}

export interface ImprovementAssessment {
  complete: boolean
  /** Stable field-like reasons for logs and tests; never learner-facing prose. */
  reasons: string[]
}

/** Below this source size, a short output may be legitimate editing. */
export const IMPROVEMENT_COLLAPSE_MIN_SOURCE_UNITS = 40
/** A complete model may shorten, but not to less than two-fifths of the draft. */
export const IMPROVEMENT_MIN_LENGTH_RATIO = 0.4
/** A complete model may expand, but not beyond three times the draft. */
export const IMPROVEMENT_MAX_LENGTH_RATIO = 3

/** Only substantial quoted phrases are checked; short L1 grammar terms pass. */
const MIN_QUOTED_FRAGMENT_CHARS = 8

const QUOTED_FRAGMENT =
  /"([^"\n]{2,120})"|“([^”\n]{2,120})”|「([^」\n]{2,120})」|『([^』\n]{2,120})』|`([^`\n]{2,120})`/gu

/**
 * A note may quote with typographic apostrophes, curly quotation marks, dashes,
 * or a Unicode ellipsis where the draft has the ASCII form. Those are
 * presentation, not different words, so fold them before comparing.
 */
function comparable(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u201B\u2032]/gu, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/gu, '"')
    .replace(/[\u2010-\u2015\u2212]/gu, '-')
    .replace(/\u2026/gu, '...')
    .replace(/\s+/gu, ' ')
    .trim()
}

/** Quotation marks nest and delimit; they are layout around the quoted words. */
function searchable(value: string): string {
  return comparable(value)
    .replace(/["「」『』`]/gu, '')
    .trim()
}

/**
 * A long quote is often trimmed with an ellipsis. Each remaining piece is
 * checked on its own, so a trimmed quote still has to name real draft text.
 */
function quotedFragments(note: string): string[] {
  const fragments: string[] = []
  for (const match of note.matchAll(QUOTED_FRAGMENT)) {
    const value = match.slice(1).find((part) => part !== undefined)
    if (!value) continue
    for (const piece of comparable(value).split(/\.{3,}/u)) {
      const normalized = searchable(piece)
      if (
        Array.from(normalized).filter((character) => !/\s/u.test(character)).length <
        MIN_QUOTED_FRAGMENT_CHARS
      ) {
        continue
      }
      fragments.push(normalized)
    }
  }
  return fragments
}

/**
 * Both the run controller and the settle path call this, so a caller cannot
 * bypass the guard and write an incomplete improvement to a document.
 */
export function assessImprovement(input: ImprovementAssessmentInput): ImprovementAssessment {
  const reasons: string[] = []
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
    for (const fragment of quotedFragments(note)) {
      if (!improved.includes(fragment) && !source.includes(fragment)) {
        reasons.push(`notesL1.${index}.quote-not-found`)
        break
      }
    }
  })

  return { complete: reasons.length === 0, reasons }
}
