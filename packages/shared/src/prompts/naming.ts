import {
  LANGUAGE_IDS,
  VARIETY_IDS,
  defaultVarietyFor,
  languageById,
  varietyById,
  type LanguageId,
  type VarietyId
} from '../languages'

/** Prompts name languages the way the learner sees them, never a bare tag. */
export function languageName(id: string): string {
  if (!(LANGUAGE_IDS as readonly string[]).includes(id)) return id
  const language = languageById(id as LanguageId)
  return language.englishName === language.endonym
    ? language.englishName
    : `${language.englishName} (${language.endonym})`
}

/**
 * The variety named for the reviewer: the stored one when it belongs to the
 * target language, else that language's default. Languages without a curated
 * variety list contribute nothing.
 */
export function varietyName(targetLanguage: string, targetVariety?: string): string | null {
  if (!(LANGUAGE_IDS as readonly string[]).includes(targetLanguage)) return null
  const language = targetLanguage as LanguageId
  if (targetVariety !== undefined && (VARIETY_IDS as readonly string[]).includes(targetVariety)) {
    const variety = varietyById(targetVariety as VarietyId)
    if (variety.language === language) return variety.englishName
  }
  return defaultVarietyFor(language)?.englishName ?? null
}
