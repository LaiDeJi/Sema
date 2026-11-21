import { LANGUAGES, type LanguageId } from '@sema/shared'

export interface UiLanguageOption {
  /** BCP-47 language id from the shared catalog. */
  code: LanguageId
  /** Endonym shown in the picker. */
  label: string
  /** English name as the secondary line. */
  english: string
  /** Which shipped copy bundle to use until this language has its own. */
  copy: 'zh-CN' | 'en'
}

/**
 * The onboarding 界面语言 list: every profile language, each row selectable.
 * Only `zh-Hans` and English have shipped copy; everything else falls back to
 * English with the settled hint. Profile-scoped selection replaces this at
 * handoff (#17).
 */
export const UI_LANGUAGE_OPTIONS: readonly UiLanguageOption[] = LANGUAGES.map((language) => ({
  code: language.id,
  label: language.endonym,
  english: language.englishName,
  copy: language.id === 'zh-Hans' ? 'zh-CN' : 'en'
}))

export function uiLanguageOption(code: string): UiLanguageOption {
  return UI_LANGUAGE_OPTIONS.find((option) => option.code === code) ?? UI_LANGUAGE_OPTIONS[0]!
}

/** `zh-Hans` gets 简体中文 copy; every other locale falls back to English. */
export function copyLanguageFor(code: string): 'zh-CN' | 'en' {
  return code === 'zh-Hans' ? 'zh-CN' : 'en'
}

export function usesFallbackCopy(code: string): boolean {
  return code !== 'zh-Hans' && code !== 'en'
}
