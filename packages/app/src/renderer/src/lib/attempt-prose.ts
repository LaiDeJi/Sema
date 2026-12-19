import { extractTextFromTipTap, type TipTapDocument } from '@sema/shared'

export const PROSE_LINE_BREAK = /\r\n|\r|\n/u

/** A blank line separates paragraphs; it never becomes an empty paragraph. */
export function isBlankProseLine(line: string): boolean {
  return line.trim().length === 0
}

/**
 * Plain attempt text becomes paragraph nodes for the non-blank lines only,
 * matching the exemplar rendering (PlainProse/DiffProse): a blank line is a
 * paragraph separator, not an empty paragraph, so restored text never gains
 * an extra line box plus two margins at a blank line. Leading, trailing, and
 * repeated blank lines therefore do not round-trip — paragraphs serialize
 * joined by a single newline. An attempt with no non-blank line (empty or
 * whitespace only) starts with one empty paragraph so the caret has somewhere
 * to land. A trailing empty paragraph created while editing serializes
 * without a trailing newline, via extractTextFromTipTap.
 */
export function attemptToDocument(attempt: string): TipTapDocument {
  const lines = attempt.split(PROSE_LINE_BREAK).filter((line) => !isBlankProseLine(line))
  return {
    type: 'doc',
    content:
      lines.length > 0
        ? lines.map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }))
        : [{ type: 'paragraph' }]
  }
}

/** Serialize edited TipTap paragraphs back to the plain attempt string. */
export function documentToAttempt(document: TipTapDocument): string {
  return extractTextFromTipTap(document)
}
