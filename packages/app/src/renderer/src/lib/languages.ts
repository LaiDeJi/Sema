export interface UiLanguageOption {
  /** BCP-47 preference key used by profiles later. */
  code: string
  /** Endonym shown in the picker. */
  label: string
  /** English name as the secondary line. */
  english: string
  /** Which shipped copy bundle to use until this language has its own. */
  copy: 'zh-CN' | 'en'
}

/**
 * The onboarding 界面语言 list. Every row is selectable; only `zh-hans` and
 * English have shipped copy, and everything else falls back to English with
 * the settled hint. Profile-scoped selection replaces this at handoff (#17).
 */
export const UI_LANGUAGE_OPTIONS: readonly UiLanguageOption[] = [
  { code: 'zh-hans', label: '简体中文', english: 'Chinese (Simplified)', copy: 'zh-CN' },
  { code: 'zh-hant', label: '繁體中文', english: 'Chinese (Traditional)', copy: 'en' },
  { code: 'en', label: 'English', english: 'English', copy: 'en' },
  { code: 'ja', label: '日本語', english: 'Japanese', copy: 'en' },
  { code: 'ko', label: '한국어', english: 'Korean', copy: 'en' },
  { code: 'fr', label: 'Français', english: 'French', copy: 'en' },
  { code: 'de', label: 'Deutsch', english: 'German', copy: 'en' },
  { code: 'es', label: 'Español', english: 'Spanish', copy: 'en' },
  { code: 'pt', label: 'Português', english: 'Portuguese', copy: 'en' },
  { code: 'it', label: 'Italiano', english: 'Italian', copy: 'en' },
  { code: 'ru', label: 'Русский', english: 'Russian', copy: 'en' },
  { code: 'ar', label: 'العربية', english: 'Arabic', copy: 'en' },
  { code: 'he', label: 'עברית', english: 'Hebrew', copy: 'en' }
]

export function uiLanguageOption(code: string): UiLanguageOption {
  return UI_LANGUAGE_OPTIONS.find((option) => option.code === code) ?? UI_LANGUAGE_OPTIONS[0]!
}

/** `zh-hans` gets 简体中文 copy; every other locale falls back to English. */
export function copyLanguageFor(code: string): 'zh-CN' | 'en' {
  return code === 'zh-hans' ? 'zh-CN' : 'en'
}

export function usesFallbackCopy(code: string): boolean {
  return code !== 'zh-hans' && code !== 'en'
}
