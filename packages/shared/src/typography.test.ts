import { describe, expect, it } from 'vitest'
import { foldTypography } from './typography'

describe('typography folding', () => {
  it('folds curly quotes and apostrophes onto ASCII', () => {
    expect(foldTypography('“don’t” and ‘it’s’ and ‛x‛ and ′y′')).toBe(
      "\"don't\" and 'it's' and 'x' and 'y'"
    )
    // NFKC decomposes U+2033 into two U+2032 primes before the fold, matching
    // the existing comparable() mapping.
    expect(foldTypography('“a„“b‟“c” ″d″')).toBe('"a""b""c" \'\'d\'\'')
  })

  it('folds dash variants and the ellipsis', () => {
    expect(foldTypography('a‐b‑c‒d–e—f―g−h')).toBe('a-b-c-d-e-f-g-h')
    expect(foldTypography('wait…')).toBe('wait...')
  })

  it('applies NFKC like the shared comparison helper', () => {
    expect(foldTypography('ﬁle')).toBe('file')
    expect(foldTypography('ＡＢＣ')).toBe('ABC')
  })
})
