import { z } from 'zod'

/**
 * The settled prose typography catalog (docs/design/typography.md).
 *
 * One stack and one metric set per script row. Languages only point at a row,
 * so the table stays the single source for prose stacks. `packages/shared`
 * stays portable: no Node or Electron APIs here.
 */
export const SCRIPT_IDS = [
  'latin',
  'hans',
  'hant',
  'japanese',
  'korean',
  'arabic',
  'hebrew'
] as const
export type ScriptId = (typeof SCRIPT_IDS)[number]

/** Space-delimited scripts count words; CJK counts characters. */
export const TARGET_UNITS = ['word', 'character'] as const
export type TargetUnit = (typeof TARGET_UNITS)[number]

export const TARGET_UNIT_LABELS: Record<TargetUnit, { zh: '词' | '字'; en: 'word' | 'character' }> =
  {
    word: { zh: '词', en: 'word' },
    character: { zh: '字', en: 'character' }
  }

export const LANGUAGE_IDS = [
  'zh-Hans',
  'zh-Hant',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'pt',
  'it',
  'ru',
  'el',
  'uk',
  'ar',
  'he',
  'vi',
  'tr',
  'nl',
  'pl',
  'sv',
  'id'
] as const
export type LanguageId = (typeof LANGUAGE_IDS)[number]

export const LanguageIdSchema = z.enum(LANGUAGE_IDS)

export const ProseScriptSchema = z.object({
  id: z.enum(SCRIPT_IDS),
  /** Full CSS font-family stack for this script row. */
  fontStack: z.string().min(1),
  /** Prose font size in px. */
  size: z.number().positive(),
  /** Unitless line-height. */
  leading: z.number().positive(),
  /** The target-unit class used for word counts and targets. */
  unit: z.enum(TARGET_UNITS),
  /** Writing direction; RTL target prose is out of v1, L1 display is in. */
  direction: z.enum(['ltr', 'rtl']),
  /** Eligible as the profile's first language (母语). */
  l1: z.boolean(),
  /** Eligible as the profile's target language (练习语言). */
  target: z.boolean()
})
export type ProseScript = z.infer<typeof ProseScriptSchema>

export const LanguageSchema = z.object({
  /** BCP-47 tag, also used for the prose `lang` attribute. */
  id: z.enum(LANGUAGE_IDS),
  /** Native name shown first in the pickers. */
  endonym: z.string().min(1),
  /** English name shown as the picker's secondary line. */
  englishName: z.string().min(1),
  /** Which row of the typography table this language uses. */
  script: z.enum(SCRIPT_IDS)
})
export type LanguageEntry = z.infer<typeof LanguageSchema>

/**
 * Written varieties — one language's regionally standardized orthography
 * (ADR-0001). They are spelling-and-punctuation conventions, never languages
 * and never spoken dialects: a script-level split (Simplified/Traditional
 * Chinese) stays a separate language row, and vocabulary drift alone never
 * earns a variety list.
 *
 * The first variety of a language is its default, so settings written before
 * varieties existed keep parsing and reviewing under that default.
 */
export const VARIETY_IDS = [
  'en-US',
  'en-GB',
  'en-CA',
  'en-AU',
  'pt-BR',
  'pt-PT',
  'de-DE',
  'de-AT',
  'de-CH'
] as const
export type VarietyId = (typeof VARIETY_IDS)[number]

export const VarietyIdSchema = z.enum(VARIETY_IDS)

export const VarietySchema = z.object({
  /** BCP-47 tag: the language plus its region. */
  id: VarietyIdSchema,
  /** The language row this variety belongs to. */
  language: z.enum(LANGUAGE_IDS),
  /** Variety name in its own language, shown first in the pickers. */
  endonym: z.string().min(1),
  /** English name, used by prompts. */
  englishName: z.string().min(1),
  /** Region shown as the picker's secondary line. */
  region: z.string().min(1)
})
export type LanguageVariety = z.infer<typeof VarietySchema>

export const VARIETIES: readonly LanguageVariety[] = [
  {
    id: 'en-US',
    language: 'en',
    endonym: 'American English',
    englishName: 'American English',
    region: 'United States'
  },
  {
    id: 'en-GB',
    language: 'en',
    endonym: 'British English',
    englishName: 'British English',
    region: 'United Kingdom'
  },
  {
    id: 'en-CA',
    language: 'en',
    endonym: 'Canadian English',
    englishName: 'Canadian English',
    region: 'Canada'
  },
  {
    id: 'en-AU',
    language: 'en',
    endonym: 'Australian English',
    englishName: 'Australian English',
    region: 'Australia'
  },
  {
    id: 'pt-BR',
    language: 'pt',
    endonym: 'Português brasileiro',
    englishName: 'Brazilian Portuguese',
    region: 'Brasil'
  },
  {
    id: 'pt-PT',
    language: 'pt',
    endonym: 'Português europeu',
    englishName: 'European Portuguese',
    region: 'Portugal'
  },
  {
    id: 'de-DE',
    language: 'de',
    endonym: 'Deutsch',
    englishName: 'German (Germany)',
    region: 'Deutschland'
  },
  {
    id: 'de-AT',
    language: 'de',
    endonym: 'Österreichisches Deutsch',
    englishName: 'Austrian German',
    region: 'Österreich'
  },
  {
    id: 'de-CH',
    language: 'de',
    endonym: 'Schweizer Hochdeutsch',
    englishName: 'Swiss Standard German',
    region: 'Schweiz'
  }
]

/** Seven rows: one stack and metric set per script. */
export const PROSE_SCRIPTS: readonly ProseScript[] = [
  {
    id: 'latin',
    fontStack:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
    size: 19,
    leading: 1.8,
    unit: 'word',
    direction: 'ltr',
    l1: true,
    target: true
  },
  {
    id: 'hans',
    fontStack:
      "'Inter', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif",
    size: 18,
    leading: 1.85,
    unit: 'character',
    direction: 'ltr',
    l1: true,
    target: true
  },
  {
    id: 'hant',
    fontStack: "'Inter', 'PingFang TC', 'Microsoft JhengHei', 'Noto Sans TC', sans-serif",
    size: 18,
    leading: 1.85,
    unit: 'character',
    direction: 'ltr',
    l1: true,
    target: true
  },
  {
    id: 'japanese',
    fontStack: "'Inter', 'Hiragino Sans', 'Yu Gothic', 'Noto Sans JP', sans-serif",
    size: 18,
    leading: 1.85,
    unit: 'character',
    direction: 'ltr',
    l1: true,
    target: true
  },
  {
    id: 'korean',
    fontStack: "'Inter', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif",
    size: 18,
    leading: 1.85,
    unit: 'character',
    direction: 'ltr',
    l1: true,
    target: true
  },
  {
    id: 'arabic',
    fontStack:
      "'Inter', 'SF Arabic', 'Geeza Pro', 'Segoe UI', Tahoma, 'Noto Naskh Arabic', sans-serif",
    size: 19,
    leading: 1.95,
    unit: 'word',
    direction: 'rtl',
    l1: true,
    target: false
  },
  {
    id: 'hebrew',
    fontStack:
      "'Inter', 'SF Hebrew', 'Arial Hebrew', 'Segoe UI', 'David', 'Noto Sans Hebrew', sans-serif",
    size: 19,
    leading: 1.85,
    unit: 'word',
    direction: 'rtl',
    l1: true,
    target: false
  }
]

/**
 * Closed v1 language list: only languages whose script has a settled stack.
 * There is no "other" escape hatch; adding a script means adding a table row.
 */
export const LANGUAGES: readonly LanguageEntry[] = [
  { id: 'zh-Hans', endonym: '简体中文', englishName: 'Chinese (Simplified)', script: 'hans' },
  { id: 'zh-Hant', endonym: '繁體中文', englishName: 'Chinese (Traditional)', script: 'hant' },
  { id: 'en', endonym: 'English', englishName: 'English', script: 'latin' },
  { id: 'ja', endonym: '日本語', englishName: 'Japanese', script: 'japanese' },
  { id: 'ko', endonym: '한국어', englishName: 'Korean', script: 'korean' },
  { id: 'fr', endonym: 'Français', englishName: 'French', script: 'latin' },
  { id: 'de', endonym: 'Deutsch', englishName: 'German', script: 'latin' },
  { id: 'es', endonym: 'Español', englishName: 'Spanish', script: 'latin' },
  { id: 'pt', endonym: 'Português', englishName: 'Portuguese', script: 'latin' },
  { id: 'it', endonym: 'Italiano', englishName: 'Italian', script: 'latin' },
  { id: 'ru', endonym: 'Русский', englishName: 'Russian', script: 'latin' },
  { id: 'el', endonym: 'Ελληνικά', englishName: 'Greek', script: 'latin' },
  { id: 'uk', endonym: 'Українська', englishName: 'Ukrainian', script: 'latin' },
  { id: 'ar', endonym: 'العربية', englishName: 'Arabic', script: 'arabic' },
  { id: 'he', endonym: 'עברית', englishName: 'Hebrew', script: 'hebrew' },
  { id: 'vi', endonym: 'Tiếng Việt', englishName: 'Vietnamese', script: 'latin' },
  { id: 'tr', endonym: 'Türkçe', englishName: 'Turkish', script: 'latin' },
  { id: 'nl', endonym: 'Nederlands', englishName: 'Dutch', script: 'latin' },
  { id: 'pl', endonym: 'Polski', englishName: 'Polish', script: 'latin' },
  { id: 'sv', endonym: 'Svenska', englishName: 'Swedish', script: 'latin' },
  { id: 'id', endonym: 'Bahasa Indonesia', englishName: 'Indonesian', script: 'latin' }
]

const scriptById = new Map(PROSE_SCRIPTS.map((script) => [script.id, script]))
const languageByIdMap = new Map(LANGUAGES.map((language) => [language.id, language]))

export function proseScript(id: ScriptId): ProseScript {
  const script = scriptById.get(id)
  if (!script) throw new Error(`Unknown prose script: ${id}`)
  return script
}

export function languageById(id: LanguageId): LanguageEntry {
  const language = languageByIdMap.get(id)
  if (!language) throw new Error(`Unknown language id: ${id}`)
  return language
}

const varietyByIdMap = new Map(VARIETIES.map((variety) => [variety.id, variety]))

export function varietyById(id: VarietyId): LanguageVariety {
  const variety = varietyByIdMap.get(id)
  if (!variety) throw new Error(`Unknown variety id: ${id}`)
  return variety
}

/** Curated varieties for a language; empty wherever orthography does not split. */
export function varietiesFor(id: LanguageId): readonly LanguageVariety[] {
  return VARIETIES.filter((variety) => variety.language === id)
}

/** The first curated variety; undefined for languages without a list. */
export function defaultVarietyFor(id: LanguageId): LanguageVariety | undefined {
  return varietiesFor(id)[0]
}

export function proseScriptForLanguage(id: LanguageId): ProseScript {
  return proseScript(languageById(id).script)
}

/** Both Chinese variants use HSK and the Simplified copy bundle. */
export function isChineseLanguage(id: LanguageId): boolean {
  return id === 'zh-Hans' || id === 'zh-Hant'
}

/** Word/character counting class for a profile language. */
export function targetUnit(id: LanguageId): TargetUnit {
  return proseScriptForLanguage(id).unit
}

/** Languages the 母语 picker may offer. */
export const l1Languages: readonly LanguageEntry[] = LANGUAGES.filter(
  (language) => scriptById.get(language.script)?.l1 === true
)

/** Languages the 练习语言 picker may offer; target RTL stays out of v1. */
export const targetLanguages: readonly LanguageEntry[] = LANGUAGES.filter(
  (language) => scriptById.get(language.script)?.target === true
)

export interface ProseAttributes {
  lang: string
  dir: 'ltr' | 'rtl'
}

/**
 * Prose `lang` and `dir` for a profile language, never a hard-coded document
 * language. Call with `profile.targetLanguage` for prose and `profile.l1` for
 * feedback explanations.
 */
export function proseAttributes(language: LanguageId): ProseAttributes {
  return { lang: language, dir: proseScriptForLanguage(language).direction }
}
