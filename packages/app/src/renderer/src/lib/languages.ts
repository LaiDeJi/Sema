import i18n from '../i18n'
import { LANGUAGES, type LanguageId } from '@sema/shared'
import { copyLanguageFor, isSimplifiedChineseTag, isTraditionalChineseTag } from './copy-language'

export { copyLanguageFor, usesFallbackCopy } from './copy-language'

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
 * The 界面语言 list: every profile language, each row selectable.
 * Only `zh-Hans` (and `zh-CN`, accepted as the same tag) has Chinese copy;
 * everything else falls back to English with the settled hint.
 */
export const UI_LANGUAGE_OPTIONS: readonly UiLanguageOption[] = LANGUAGES.map((language) => ({
  code: language.id,
  label: language.endonym,
  english: language.englishName,
  copy: copyLanguageFor(language.id)
}))

/** Applies a profile-scoped UI language to i18next and the document element. */
export function applyUiLanguage(code: string): void {
  const copy = copyLanguageFor(code)
  document.documentElement.lang = copy
  void i18n.changeLanguage(copy)
}

export function uiLanguageOption(code: string): UiLanguageOption {
  const tag = code.trim().toLowerCase()
  const exact = UI_LANGUAGE_OPTIONS.find((option) => option.code.toLowerCase() === tag)
  if (exact) return exact
  if (isSimplifiedChineseTag(tag)) {
    return (
      UI_LANGUAGE_OPTIONS.find((option) => option.code === 'zh-Hans') ?? UI_LANGUAGE_OPTIONS[0]!
    )
  }
  if (isTraditionalChineseTag(tag)) {
    return (
      UI_LANGUAGE_OPTIONS.find((option) => option.code === 'zh-Hant') ?? UI_LANGUAGE_OPTIONS[0]!
    )
  }

  // A regional tag such as en-US or pt-BR still names the catalog language.
  const primary = tag.split('-')[0]
  const base = UI_LANGUAGE_OPTIONS.find((option) => option.code.toLowerCase() === primary)
  return base ?? UI_LANGUAGE_OPTIONS[0]!
}
