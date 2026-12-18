import { quotedFragments, searchable } from './improvement-quotes'

export interface ImprovementNotesOrderInput {
  sourceText: string
  improvedText: string
  notesL1: readonly string[]
}

/** Short target-language quotes still anchor a note; 1-character noise is skipped. */
const MIN_ORDER_QUOTED_CHARS = 2

/**
 * Orders teaching notes in essay order: the earliest quoted passage in the
 * improved text anchors each note, falling back to a passage only in the draft
 * (a removed phrase) scaled to its approximate improved position. Notes with no
 * locatable quote keep their relative order at the end. The sort is stable, so
 * equal anchors keep the model's order.
 */
export function orderImprovementNotes({
  sourceText,
  improvedText,
  notesL1
}: ImprovementNotesOrderInput): string[] {
  const source = searchable(sourceText)
  const improved = searchable(improvedText)
  const keyed = notesL1.map((note, index) => {
    const fragments = quotedFragments(note, {
      minNonSpaceChars: MIN_ORDER_QUOTED_CHARS,
      singleQuotes: true
    })
    const improvedPositions = fragments
      .map((fragment) => improved.indexOf(fragment))
      .filter((position) => position >= 0)
    let anchor: number
    if (improvedPositions.length > 0) {
      anchor = Math.min(...improvedPositions)
    } else {
      const sourcePositions = fragments
        .map((fragment) => source.indexOf(fragment))
        .filter((position) => position >= 0)
      if (sourcePositions.length === 0) {
        anchor = Number.POSITIVE_INFINITY
      } else {
        const position = Math.min(...sourcePositions)
        anchor =
          source.length > 0 && improved.length > 0
            ? (position / source.length) * improved.length
            : position
      }
    }
    return { note, index, anchor }
  })
  keyed.sort((left, right) => {
    if (left.anchor !== right.anchor) return left.anchor - right.anchor
    return left.index - right.index
  })
  return keyed.map((entry) => entry.note)
}
