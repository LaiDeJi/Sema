/**
 * Shared quotation extraction for teaching notes. The completeness guard and
 * note ordering read the same quoted spans but apply different length and
 * delimiter policies.
 */
export interface QuotedFragmentOptions {
  /** Longest quoted span to read; absent means no ceiling. */
  maxChars?: number
  /** Minimum non-whitespace characters a fragment needs to count. */
  minNonSpaceChars: number
  /** Recognize single-quoted passages too. */
  singleQuotes?: boolean
}

const patterns = new Map<string, RegExp>()

function quotePattern(options: QuotedFragmentOptions): RegExp {
  const key = `${options.maxChars ?? ''}:${options.singleQuotes === true}`
  const cached = patterns.get(key)
  if (cached) return cached
  const quantifier = options.maxChars === undefined ? '{2,}' : `{2,${options.maxChars}}`
  const parts = [
    `"([^"\\n]${quantifier})"`,
    `“([^”\\n]${quantifier})”`,
    `「([^」\\n]${quantifier})」`,
    `『([^』\\n]${quantifier})』`,
    '`([^`\\n]' + quantifier + ')`'
  ]
  if (options.singleQuotes === true) {
    parts.push(`(?<![A-Za-z0-9])'([^'\\n]${quantifier})'(?![A-Za-z0-9])`)
    parts.push(`‘([^’\\n]${quantifier})’`)
  }
  const pattern = new RegExp(parts.join('|'), 'gu')
  patterns.set(key, pattern)
  return pattern
}

/**
 * A note may quote with typographic apostrophes, curly quotation marks, dashes,
 * or a Unicode ellipsis where the draft has the ASCII form. Those are
 * presentation, not different words, so fold them before comparing.
 */
export function comparable(value: string): string {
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
export function searchable(value: string): string {
  return comparable(value)
    .replace(/["「」『』`]/gu, '')
    .trim()
}

/**
 * A long quote is often trimmed with an ellipsis. Each remaining piece is
 * checked on its own, so a trimmed quote still has to name real draft text.
 */
export function quotedFragments(note: string, options: QuotedFragmentOptions): string[] {
  const fragments: string[] = []
  for (const match of note.matchAll(quotePattern(options))) {
    const value = match.slice(1).find((part) => part !== undefined)
    if (!value) continue
    for (const piece of comparable(value).split(/\.{3,}/u)) {
      const normalized = searchable(piece)
      if (
        Array.from(normalized).filter((character) => !/\s/u.test(character)).length <
        options.minNonSpaceChars
      ) {
        continue
      }
      fragments.push(normalized)
    }
  }
  return fragments
}
