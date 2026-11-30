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

function compact(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

function quotedFragments(note: string): string[] {
  const fragments: string[] = []
  for (const match of note.matchAll(QUOTED_FRAGMENT)) {
    const value = match.slice(1).find((part) => part !== undefined)
    if (!value) continue
    const normalized = compact(value)
    if (
      Array.from(normalized).filter((character) => !/\s/u.test(character)).length <
      MIN_QUOTED_FRAGMENT_CHARS
    ) {
      continue
    }
    fragments.push(normalized)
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

  const improved = compact(input.improvedText)
  const source = compact(input.sourceText)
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
