/**
 * Folds presentation-only typographic variants onto their ASCII forms:
 * curly single quotes/apostrophes, curly double quotes, dash variants, and a
 * Unicode ellipsis. Matching and display diffing share this mapping so
 * typography never reads as different wording; the stored prose is untouched.
 */
export function foldTypography(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u201B\u2032]/gu, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/gu, '"')
    .replace(/[\u2010-\u2015\u2212]/gu, '-')
    .replace(/\u2026/gu, '...')
}
