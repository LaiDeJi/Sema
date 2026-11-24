import { describe, expect, it } from 'vitest'
import {
  PROFILE_SCHEMA_VERSION,
  ProfileDraftSchema,
  ProfileSettingsSchema,
  ProfileUpdatePayloadSchema,
  defaultProfileDraft,
  languageFromLocale
} from './profile'

const draft = {
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: []
}

const stored = { schemaVersion: PROFILE_SCHEMA_VERSION, id: 'profile-1', ...draft }

describe('profile contract', () => {
  it('parses a stored profile and trims the name', () => {
    const parsed = ProfileSettingsSchema.parse({ ...stored, name: '  林  ' })

    expect(parsed.id).toBe('profile-1')
    expect(parsed.name).toBe('林')
    expect(parsed.schemaVersion).toBe(1)
  })

  it('keeps the name between 1 and 24 characters after trimming', () => {
    expect(ProfileDraftSchema.safeParse({ ...draft, name: '' }).success).toBe(false)
    expect(ProfileDraftSchema.safeParse({ ...draft, name: '   ' }).success).toBe(false)
    expect(ProfileDraftSchema.safeParse({ ...draft, name: '字'.repeat(24) }).success).toBe(true)
    expect(ProfileDraftSchema.safeParse({ ...draft, name: '字'.repeat(25) }).success).toBe(false)
    expect(ProfileDraftSchema.parse({ ...draft, name: `  ${'字'.repeat(24)}  ` }).name).toBe(
      '字'.repeat(24)
    )
  })

  it('accepts only catalog languages for the language pair', () => {
    expect(ProfileDraftSchema.safeParse({ ...draft, l1: 'xx' }).success).toBe(false)
    expect(ProfileDraftSchema.safeParse({ ...draft, targetLanguage: 'xx' }).success).toBe(false)

    // Arabic and Hebrew are L1-display entries; target RTL is out of v1.
    expect(ProfileDraftSchema.safeParse({ ...draft, l1: 'ar', targetLanguage: 'en' }).success).toBe(
      true
    )
    expect(ProfileDraftSchema.safeParse({ ...draft, l1: 'en', targetLanguage: 'ar' }).success).toBe(
      false
    )
    expect(ProfileDraftSchema.safeParse({ ...draft, l1: 'en', targetLanguage: 'he' }).success).toBe(
      false
    )
  })

  it('rejects the same first and practice language', () => {
    expect(
      ProfileDraftSchema.safeParse({ ...draft, l1: 'zh-Hans', targetLanguage: 'zh-Hans' }).success
    ).toBe(false)
  })

  it('accepts only a variety of the practice language (ADR-0001)', () => {
    expect(ProfileDraftSchema.safeParse({ ...draft, targetVariety: 'en-GB' }).success).toBe(true)
    expect(ProfileDraftSchema.safeParse({ ...draft, targetVariety: 'pt-BR' }).success).toBe(false)
    expect(
      ProfileDraftSchema.safeParse({
        ...draft,
        targetLanguage: 'pt',
        targetVariety: 'pt-PT'
      }).success
    ).toBe(true)
    // Absent targetVariety means the language's default; older settings parse unchanged.
    expect(ProfileSettingsSchema.parse(stored).targetVariety).toBeUndefined()
  })

  it('scopes the level to the target language framework', () => {
    const japanese = { ...draft, targetLanguage: 'ja', level: { framework: 'jlpt', level: 'N3' } }
    expect(ProfileDraftSchema.safeParse(japanese).success).toBe(true)

    expect(
      ProfileDraftSchema.safeParse({
        ...japanese,
        level: { framework: 'cefr', level: 'B1' }
      }).success
    ).toBe(false)

    expect(
      ProfileDraftSchema.safeParse({
        ...draft,
        targetLanguage: 'zh-Hant',
        level: { framework: 'hsk', level: '7-9' }
      }).success
    ).toBe(true)

    expect(
      ProfileDraftSchema.safeParse({
        ...draft,
        targetLanguage: 'zh-Hans',
        level: { framework: 'hsk', level: '9' }
      }).success
    ).toBe(false)
  })

  it('keeps the UI language a BCP-47 tag, not a hard-coded enum', () => {
    expect(ProfileDraftSchema.safeParse({ ...draft, uiLanguage: 'zh-CN' }).success).toBe(true)
    expect(ProfileDraftSchema.safeParse({ ...draft, uiLanguage: 'pt-BR' }).success).toBe(true)
    expect(ProfileDraftSchema.safeParse({ ...draft, uiLanguage: '' }).success).toBe(false)
    expect(ProfileDraftSchema.safeParse({ ...draft, uiLanguage: 'not a tag' }).success).toBe(false)
  })

  it('stores scenarios as preset ids or custom text, never a bare string', () => {
    const parsed = ProfileDraftSchema.parse({
      ...draft,
      scenarios: [
        { kind: 'preset', id: 'daily' },
        { kind: 'custom', text: '  旅行日记  ' }
      ]
    })

    expect(parsed.scenarios).toEqual([
      { kind: 'preset', id: 'daily' },
      { kind: 'custom', text: '旅行日记' }
    ])

    expect(
      ProfileDraftSchema.safeParse({ ...draft, scenarios: [{ kind: 'preset', id: 'other' }] })
        .success
    ).toBe(false)
    expect(
      ProfileDraftSchema.safeParse({ ...draft, scenarios: [{ kind: 'custom', text: '   ' }] })
        .success
    ).toBe(false)
    expect(
      ProfileDraftSchema.safeParse({
        ...draft,
        scenarios: [{ kind: 'custom', text: '字'.repeat(31) }]
      }).success
    ).toBe(false)
    expect(ProfileDraftSchema.safeParse({ ...draft, scenarios: ['daily'] }).success).toBe(false)
  })

  it('keeps the optional level-suggestion dismissal out of old files', () => {
    const parsed = ProfileSettingsSchema.parse(stored)
    expect(parsed.levelSuggestionDismissal).toBeUndefined()

    const dismissed = ProfileSettingsSchema.parse({
      ...stored,
      levelSuggestionDismissal: {
        at: '2026-11-21T06:00:00.000Z',
        framework: 'cefr',
        level: 'B2'
      }
    })
    expect(dismissed.levelSuggestionDismissal).toEqual({
      at: '2026-11-21T06:00:00.000Z',
      framework: 'cefr',
      level: 'B2'
    })
    expect(
      ProfileSettingsSchema.safeParse({
        ...stored,
        levelSuggestionDismissal: { at: 'yesterday', framework: 'cefr', level: 'B2' }
      }).success
    ).toBe(false)
  })

  it('has no provider data in the final shape', () => {
    const parsed = ProfileSettingsSchema.parse({
      ...stored,
      provider: {
        id: 'deepseek',
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com',
        modelId: 'deepseek-chat'
      }
    })

    expect('provider' in parsed).toBe(false)
    expect(Object.keys(parsed)).toEqual([
      'schemaVersion',
      'id',
      'name',
      'l1',
      'targetLanguage',
      'uiLanguage',
      'level',
      'scenarios'
    ])
  })
})

describe('profile update contract', () => {
  it('accepts the four preference fields with the profile id', () => {
    const parsed = ProfileUpdatePayloadSchema.parse({
      id: 'profile-1',
      name: '  林  ',
      uiLanguage: 'ja',
      level: { framework: 'cefr', level: 'B2' },
      scenarios: [
        { kind: 'preset', id: 'email' },
        { kind: 'custom', text: '  旅行日记  ' }
      ]
    })

    expect(parsed).toEqual({
      id: 'profile-1',
      name: '林',
      uiLanguage: 'ja',
      level: { framework: 'cefr', level: 'B2' },
      scenarios: [
        { kind: 'preset', id: 'email' },
        { kind: 'custom', text: '旅行日记' }
      ]
    })
  })

  it('accepts one field alone, so a row saves without a whole profile', () => {
    expect(ProfileUpdatePayloadSchema.safeParse({ id: 'p1', name: '林' }).success).toBe(true)
    expect(
      ProfileUpdatePayloadSchema.safeParse({ id: 'p1', level: { framework: 'hsk', level: '4' } })
        .success
    ).toBe(true)
  })

  it('writes and resets the written variety through the same channel (ADR-0001)', () => {
    expect(ProfileUpdatePayloadSchema.parse({ id: 'p1', targetVariety: 'en-GB' })).toEqual({
      id: 'p1',
      targetVariety: 'en-GB'
    })
    // `null` resets to the language's default variety.
    expect(ProfileUpdatePayloadSchema.parse({ id: 'p1', targetVariety: null })).toEqual({
      id: 'p1',
      targetVariety: null
    })
    expect(ProfileUpdatePayloadSchema.safeParse({ id: 'p1', targetVariety: 'en-ZZ' }).success).toBe(
      false
    )
  })

  it('writes and clears a level-suggestion dismissal through the same channel', () => {
    const dismissal = {
      at: '2026-11-21T06:00:00.000Z',
      framework: 'cefr',
      level: 'B2'
    }
    expect(
      ProfileUpdatePayloadSchema.parse({ id: 'p1', levelSuggestionDismissal: dismissal })
    ).toEqual({ id: 'p1', levelSuggestionDismissal: dismissal })
    // `null` is 重新查看: the store removes the stored dismissal.
    expect(ProfileUpdatePayloadSchema.parse({ id: 'p1', levelSuggestionDismissal: null })).toEqual({
      id: 'p1',
      levelSuggestionDismissal: null
    })
    expect(
      ProfileUpdatePayloadSchema.safeParse({
        id: 'p1',
        levelSuggestionDismissal: { at: 'now', framework: 'cefr', level: 'B2' }
      }).success
    ).toBe(false)
    expect(
      ProfileUpdatePayloadSchema.safeParse({
        id: 'p1',
        levelSuggestionDismissal: { at: dismissal.at, framework: 'delta', level: 'B2' }
      }).success
    ).toBe(false)
  })

  it('rejects the language pair, provider data, and lifecycle fields', () => {
    for (const forbidden of [
      { l1: 'ja' },
      { targetLanguage: 'ja' },
      { provider: { id: 'deepseek' } },
      { schemaVersion: 2 },
      { createdAt: '2026-11-21T00:00:00.000Z' }
    ]) {
      expect(ProfileUpdatePayloadSchema.safeParse({ id: 'p1', ...forbidden }).success).toBe(false)
    }
  })

  it('rejects an empty update and unknown fields', () => {
    expect(ProfileUpdatePayloadSchema.safeParse({ id: 'p1' }).success).toBe(false)
    expect(ProfileUpdatePayloadSchema.safeParse({ id: 'p1', name: undefined }).success).toBe(false)
    expect(ProfileUpdatePayloadSchema.safeParse({ id: 'p1', theme: 'paper' }).success).toBe(false)
    expect(ProfileUpdatePayloadSchema.safeParse({ name: '林' }).success).toBe(false)
  })

  it('validates each field with the profile rules', () => {
    expect(ProfileUpdatePayloadSchema.safeParse({ id: 'p1', name: '   ' }).success).toBe(false)
    expect(ProfileUpdatePayloadSchema.safeParse({ id: 'p1', name: '字'.repeat(25) }).success).toBe(
      false
    )
    expect(
      ProfileUpdatePayloadSchema.safeParse({ id: 'p1', uiLanguage: 'not a tag' }).success
    ).toBe(false)
    expect(
      ProfileUpdatePayloadSchema.safeParse({
        id: 'p1',
        scenarios: [{ kind: 'preset', id: 'other' }]
      }).success
    ).toBe(false)
  })
})

describe('profile defaults', () => {
  it('maps OS locales to catalog languages and ignores unsupported scripts', () => {
    expect(languageFromLocale('zh-CN')).toBe('zh-Hans')
    expect(languageFromLocale('zh-SG')).toBe('zh-Hans')
    expect(languageFromLocale('zh-TW')).toBe('zh-Hant')
    expect(languageFromLocale('zh-HK')).toBe('zh-Hant')
    expect(languageFromLocale('en-US')).toBe('en')
    expect(languageFromLocale('ja-JP')).toBe('ja')
    expect(languageFromLocale('ko-KR')).toBe('ko')
    expect(languageFromLocale('pt-BR')).toBe('pt')
    expect(languageFromLocale('ar-EG')).toBe('ar')
    expect(languageFromLocale('th-TH')).toBeNull()
    expect(languageFromLocale('')).toBeNull()
  })

  it('defaults a Chinese OS to a Chinese profile that practices English', () => {
    expect(defaultProfileDraft('zh-CN')).toEqual({
      name: '',
      l1: 'zh-Hans',
      targetLanguage: 'en',
      uiLanguage: 'zh-Hans',
      level: { framework: 'cefr', level: 'B1' },
      scenarios: []
    })
  })

  it('defaults an English OS to a Chinese practice language on HSK', () => {
    expect(defaultProfileDraft('en-US')).toEqual({
      name: '',
      l1: 'en',
      targetLanguage: 'zh-Hans',
      uiLanguage: 'en',
      level: { framework: 'hsk', level: '5' },
      scenarios: []
    })
  })

  it('uses the Chinese copy default for either Chinese variant', () => {
    expect(defaultProfileDraft('zh-TW').l1).toBe('zh-Hant')
    expect(defaultProfileDraft('zh-TW').uiLanguage).toBe('zh-Hans')
  })

  it('falls back to Simplified Chinese for an unsupported OS locale', () => {
    expect(defaultProfileDraft('th-TH').l1).toBe('zh-Hans')
    expect(defaultProfileDraft('th-TH').targetLanguage).toBe('en')
  })

  it('produces a draft that passes the contract once the name is filled', () => {
    const defaults = defaultProfileDraft('ja-JP')
    expect(ProfileDraftSchema.safeParse({ ...defaults, name: '佐藤' }).success).toBe(true)
  })
})
