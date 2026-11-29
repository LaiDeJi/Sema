import { countWritingUnits } from './documents'
import type { TargetUnit } from './languages'

/**
 * Conservative completeness checks for a goal-level refinement (docs/design/
 * feedback-studio.md). A refinement is a complete model of the draft, not a
 * summary: it must keep the draft's scale and paragraph structure, and its
 * teaching notes may not invent quoted text. The checks deliberately sit far
 * from normal editing so they reject obvious collapse without policing style.
 */
export interface RefinementAssessmentInput {
  sourceText: string
  refinedText: string
  notesL1: readonly string[]
  unit: TargetUnit
}

export interface RefinementAssessment {
  complete: boolean
  /** Stable field-like reasons for logs and tests; never learner-facing prose. */
  reasons: string[]
}

/** Below this source size, a short output may be legitimate editing. */
export const REFINEMENT_COLLAPSE_MIN_SOURCE_UNITS = 40
/** A complete model may shorten, but not to less than two-fifths of the draft. */
export const REFINEMENT_MIN_LENGTH_RATIO = 0.4
/** A complete model may expand, but not beyond three times the draft. */
export const REFINEMENT_MAX_LENGTH_RATIO = 3
/** A draft with at least this many lines must keep at least half of them. */
export const REFINEMENT_LINE_LOSS_MIN_SOURCE_LINES = 3

/** Only substantial quoted phrases are checked; short L1 grammar terms pass. */
const MIN_QUOTED_FRAGMENT_CHARS = 8

const QUOTED_FRAGMENT =
  /"([^"\n]{2,120})"|“([^”\n]{2,120})”|「([^」\n]{2,120})」|『([^』\n]{2,120})』|`([^`\n]{2,120})`/gu

function nonEmptyLines(text: string): number {
  return text.split(/\r?\n/u).filter((line) => line.trim().length > 0).length
}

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
 * bypass the guard and write an incomplete refinement to a document.
 */
export function assessRefinement(input: RefinementAssessmentInput): RefinementAssessment {
  const reasons: string[] = []
  const sourceUnits = countWritingUnits(input.sourceText, input.unit)
  const outputUnits = countWritingUnits(input.refinedText, input.unit)

  if (
    sourceUnits >= REFINEMENT_COLLAPSE_MIN_SOURCE_UNITS &&
    outputUnits < sourceUnits * REFINEMENT_MIN_LENGTH_RATIO
  ) {
    reasons.push('source-output-collapse')
  }

  if (sourceUnits > 0 && outputUnits > sourceUnits * REFINEMENT_MAX_LENGTH_RATIO) {
    reasons.push('target-length')
  }

  const sourceLines = nonEmptyLines(input.sourceText)
  const outputLines = nonEmptyLines(input.refinedText)
  if (
    sourceLines >= REFINEMENT_LINE_LOSS_MIN_SOURCE_LINES &&
    outputLines < Math.ceil(sourceLines / 2)
  ) {
    reasons.push('source-output-line-loss')
  }

  const refined = compact(input.refinedText)
  const source = compact(input.sourceText)
  input.notesL1.forEach((note, index) => {
    for (const fragment of quotedFragments(note)) {
      if (!refined.includes(fragment) && !source.includes(fragment)) {
        reasons.push(`notesL1.${index}.quote-not-found`)
        break
      }
    }
  })

  return { complete: reasons.length === 0, reasons }
}
