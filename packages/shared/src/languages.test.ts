import { describe, expect, it } from 'vitest'
import {
  LANGUAGES,
  LanguageSchema,
  PROSE_SCRIPTS,
  ProseScriptSchema,
  TARGET_UNIT_LABELS,
  VARIETIES,
  VarietySchema,
  defaultVarietyFor,
  languageById,
  l1Languages,
  proseAttributes,
  proseScriptForLanguage,
  targetLanguages,
  targetUnit,
  varietiesFor,
  varietyById
} from './languages'

describe('prose script catalog', () => {
  it('has the seven settled script rows', () => {
    expect(PROSE_SCRIPTS.map((script) => script.id)).toEqual([
      'latin',
      'hans',
      'hant',
      'japanese',
      'korean',
      'arabic',
      'hebrew'
    ])
  })

  it('carries the settled stack and metrics for Latin, Cyrillic and Greek', () => {
    const latin = proseScriptForLanguage('ru')
    expect(latin.id).toBe('latin')
    expect(latin.fontStack).toBe(
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif"
    )
    expect(latin.size).toBe(19)
    expect(latin.leading).toBe(1.8)
    expect(latin.unit).toBe('word')
  })

  it('sets CJK prose to 18/1.85 and keeps Simplified and Traditional apart', () => {
    const hans = proseScriptForLanguage('zh-Hans')
    const hant = proseScriptForLanguage('zh-Hant')

    expect([hans.size, hans.leading]).toEqual([18, 1.85])
    expect([hant.size, hant.leading]).toEqual([18, 1.85])
    expect(hans.fontStack).toContain('PingFang SC')
    expect(hans.fontStack).toContain('Microsoft YaHei')
    expect(hant.fontStack).toContain('PingFang TC')
    expect(hant.fontStack).toContain('Microsoft JhengHei')
    expect(hant.fontStack).not.toContain('PingFang SC')
    expect(hant.fontStack).not.toContain('Microsoft YaHei')
    expect(hant.fontStack).not.toContain('Hiragino Sans GB')
    expect(hant.fontStack).not.toContain('Noto Sans SC')
  })

  it('gives Japanese and Korean their own stacks at the CJK metrics', () => {
    expect(proseScriptForLanguage('ja').fontStack).toContain('Hiragino Sans')
    expect(proseScriptForLanguage('ko').fontStack).toContain('Apple SD Gothic Neo')
    expect(proseScriptForLanguage('ja').unit).toBe('character')
    expect(proseScriptForLanguage('ko').unit).toBe('character')
  })

  it('keeps the Arabic and Hebrew L1 metrics and units', () => {
    const arabic = proseScriptForLanguage('ar')
    const hebrew = proseScriptForLanguage('he')

    expect([arabic.size, arabic.leading]).toEqual([19, 1.95])
    expect([hebrew.size, hebrew.leading]).toEqual([19, 1.85])
    expect(arabic.fontStack).toContain('Geeza Pro')
    expect(hebrew.fontStack).toContain('Arial Hebrew')
    expect(arabic.unit).toBe('word')
    expect(hebrew.unit).toBe('word')
  })

  it('admits Arabic and Hebrew as L1 only', () => {
    const arabic = proseScriptForLanguage('ar')
    const hebrew = proseScriptForLanguage('he')
    expect([arabic.l1, arabic.target]).toEqual([true, false])
    expect([hebrew.l1, hebrew.target]).toEqual([true, false])

    expect(targetLanguages.map((language) => language.id)).not.toContain('ar')
    expect(targetLanguages.map((language) => language.id)).not.toContain('he')
    expect(l1Languages.map((language) => language.id)).toContain('ar')
    expect(l1Languages.map((language) => language.id)).toContain('he')
  })

  it('exposes every supported target script through the language list', () => {
    const ids = targetLanguages.map((language) => language.id)
    expect(ids).toEqual(
      expect.arrayContaining(['en', 'ru', 'el', 'zh-Hans', 'zh-Hant', 'ja', 'ko'])
    )
    expect(new Set(LANGUAGES.map((language) => language.id)).size).toBe(LANGUAGES.length)
  })

  it('parses the catalog with its schemas and rejects unknown ids', () => {
    expect(ProseScriptSchema.array().parse(PROSE_SCRIPTS)).toHaveLength(7)
    expect(LanguageSchema.array().parse(LANGUAGES)).toHaveLength(LANGUAGES.length)

    expect(
      LanguageSchema.safeParse({
        id: 'xx',
        endonym: 'Unknown',
        englishName: 'Unknown',
        script: 'latin'
      }).success
    ).toBe(false)
  })

  it('names the target unit class 词 for space-delimited scripts and 字 for CJK', () => {
    expect(TARGET_UNIT_LABELS.word).toEqual({ zh: '词', en: 'word' })
    expect(TARGET_UNIT_LABELS.character).toEqual({ zh: '字', en: 'character' })
    expect(proseScriptForLanguage('en').unit).toBe('word')
    expect(proseScriptForLanguage('ja').unit).toBe('character')
    expect(targetUnit('en')).toBe('word')
    expect(targetUnit('zh-Hant')).toBe('character')
  })

  it('derives prose lang and dir from the profile language id', () => {
    expect(proseAttributes('zh-Hant')).toEqual({ lang: 'zh-Hant', dir: 'ltr' })
    expect(proseAttributes('ar')).toEqual({ lang: 'ar', dir: 'rtl' })
    expect(languageById('ja').endonym).toBe('日本語')
  })
})

describe('written varieties (ADR-0001)', () => {
  it('curates a list only where orthography splits', () => {
    expect(varietiesFor('en').map((variety) => variety.id)).toEqual([
      'en-US',
      'en-GB',
      'en-CA',
      'en-AU'
    ])
    expect(varietiesFor('pt').map((variety) => variety.id)).toEqual(['pt-BR', 'pt-PT'])
    expect(varietiesFor('de').map((variety) => variety.id)).toEqual(['de-DE', 'de-AT', 'de-CH'])

    for (const id of ['zh-Hans', 'zh-Hant', 'ja', 'ko', 'es', 'fr', 'nl', 'ar'] as const) {
      expect(varietiesFor(id)).toEqual([])
    }
  })

  it('treats the first variety as the language default', () => {
    expect(defaultVarietyFor('en')?.id).toBe('en-US')
    expect(defaultVarietyFor('pt')?.id).toBe('pt-BR')
    expect(defaultVarietyFor('de')?.id).toBe('de-DE')
    expect(defaultVarietyFor('ja')).toBeUndefined()
  })

  it('resolves variety ids with their language and name', () => {
    expect(varietyById('en-GB')).toMatchObject({
      language: 'en',
      englishName: 'British English',
      region: 'United Kingdom'
    })
    expect(varietyById('de-CH').englishName).toBe('Swiss Standard German')
    expect(varietyById('pt-PT').language).toBe('pt')
  })

  it('parses the catalog with its schema', () => {
    expect(VarietySchema.array().parse(VARIETIES)).toHaveLength(9)
    expect(
      VarietySchema.safeParse({
        id: 'en-ZZ',
        language: 'en',
        endonym: 'Unknown',
        englishName: 'Unknown',
        region: 'Nowhere'
      }).success
    ).toBe(false)
  })
})
