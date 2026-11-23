import { describe, expect, it } from 'vitest'
import { draftSeededWithUiLanguage, firstRunUiLanguage } from './wizard-language'

describe('first-run wizard language', () => {
  it('follows the OS locale on an English machine (#32)', () => {
    expect(firstRunUiLanguage('en-US')).toBe('en')
    expect(firstRunUiLanguage('en-GB')).toBe('en')
  })

  it('follows the OS locale on a Chinese machine (#32)', () => {
    expect(firstRunUiLanguage('zh-CN')).toBe('zh-Hans')
    expect(firstRunUiLanguage('zh-TW')).toBe('zh-Hans')
  })

  it('keeps the settled draft fallback for unsupported locales', () => {
    expect(firstRunUiLanguage('th-TH')).toBe('zh-Hans')
  })
})

describe('profile draft seeded from the wizard', () => {
  it('keeps the wizard language when the OS locale disagrees (#32)', () => {
    // The reported bug: an en-US machine must not flip a zh-Hans wizard to English.
    expect(draftSeededWithUiLanguage('en-US', 'zh-Hans').uiLanguage).toBe('zh-Hans')
    expect(draftSeededWithUiLanguage('zh-CN', 'en').uiLanguage).toBe('en')
  })

  it('still derives L1, target, and level from the OS locale', () => {
    const draft = draftSeededWithUiLanguage('en-US', 'zh-Hans')

    expect(draft.l1).toBe('en')
    expect(draft.targetLanguage).toBe('zh-Hans')
    expect(draft.uiLanguage).toBe('zh-Hans')
  })
})
