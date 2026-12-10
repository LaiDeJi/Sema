import { z } from 'zod'
import type { Appearance } from './appearance'
import {
  LANGUAGES,
  LanguageIdSchema,
  VarietyIdSchema,
  isChineseLanguage,
  proseScriptForLanguage,
  varietyById,
  type LanguageId
} from './languages'
import { LevelRefSchema, defaultLevelForLanguage, frameworkForLanguage } from './levels'
import { LevelSuggestionDismissalSchema } from './level-impressions'
import { ScenarioIdSchema } from './scenarios'

/**
 * A profile's stored settings, one `profiles/<id>/settings.json` per profile.
 * The app-level model connection is not part of the profile: API keys never
 * belong here, and `provider` was deleted when connections became app-level.
 */
export const PROFILE_SCHEMA_VERSION = 1

export const PROFILE_NAME_MAX = 24
export const PROFILE_SCENARIO_CUSTOM_MAX = 30

/** Required in the UI; trimmed before the 1–24 check. */
export const ProfileNameSchema = z.string().trim().min(1).max(PROFILE_NAME_MAX)

/**
 * BCP-47 is a tag, not an enum: shipped copy is en + zh-CN, and every other
 * selection falls back to English until its translation lands.
 */
export const UiLanguageSchema = z
  .string()
  .trim()
  .min(2)
  .max(35)
  .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/, 'Expected a BCP-47 language tag')

export const ProfileScenarioSchema = z.discriminatedUnion('kind', [
  /** One of the six catalog presets; the label follows the UI language. */
  z.object({ kind: z.literal('preset'), id: ScenarioIdSchema }),
  /** Free text, trimmed; never a bare string in settings. */
  z.object({
    kind: z.literal('custom'),
    text: z.string().trim().min(1).max(PROFILE_SCENARIO_CUSTOM_MAX)
  })
])
export type ProfileScenario = z.infer<typeof ProfileScenarioSchema>

const ProfileFieldsShape = {
  name: ProfileNameSchema,
  /** First language — every explanation and category is written in it. */
  l1: LanguageIdSchema,
  /** The one target language this profile practices; RTL targets stay out. */
  targetLanguage: LanguageIdSchema,
  /**
   * The written variety, e.g. `en-GB` (ADR-0001). Optional so settings written
   * before varieties existed parse unchanged; absent means the language's
   * default variety.
   */
  targetVariety: VarietyIdSchema.optional(),
  uiLanguage: UiLanguageSchema,
  /** Framework-scoped, e.g. `{ framework: 'hsk', level: '5' }`. */
  level: LevelRefSchema,
  scenarios: z.array(ProfileScenarioSchema),
  /**
   * `先不改`: the suggestion the user has put aside. Optional so a pre-#29
   * `settings.json` parses unchanged; `重新查看` removes it.
   */
  levelSuggestionDismissal: LevelSuggestionDismissalSchema.optional()
}

type ProfileFields = z.infer<z.ZodObject<typeof ProfileFieldsShape>>

function checkProfileFields(value: ProfileFields, ctx: z.RefinementCtx): void {
  if (!proseScriptForLanguage(value.l1).l1) {
    ctx.addIssue({
      code: 'custom',
      message: `${value.l1} is not available as a first language`,
      path: ['l1']
    })
  }

  // Arabic and Hebrew are L1-display entries; target RTL prose is out of v1.
  if (!proseScriptForLanguage(value.targetLanguage).target) {
    ctx.addIssue({
      code: 'custom',
      message: `${value.targetLanguage} is not available as a practice language`,
      path: ['targetLanguage']
    })
  }

  if (value.l1 === value.targetLanguage) {
    ctx.addIssue({
      code: 'custom',
      message: 'First and practice language must differ',
      path: ['targetLanguage']
    })
  }

  if (
    value.targetVariety !== undefined &&
    varietyById(value.targetVariety).language !== value.targetLanguage
  ) {
    ctx.addIssue({
      code: 'custom',
      message: `${value.targetVariety} is not a variety of ${value.targetLanguage}`,
      path: ['targetVariety']
    })
  }

  const expectedFramework = frameworkForLanguage(value.targetLanguage)
  if (value.level.framework !== expectedFramework.id) {
    ctx.addIssue({
      code: 'custom',
      message: `Level framework must be ${expectedFramework.id} for ${value.targetLanguage}`,
      path: ['level', 'framework']
    })
  } else if (!expectedFramework.levels.some((level) => level.code === value.level.level)) {
    ctx.addIssue({
      code: 'custom',
      message: `Unknown ${value.level.framework} level: ${value.level.level}`,
      path: ['level', 'level']
    })
  }
}

/** What the renderer sends to `profiles:create`; main owns id and version. */
export const ProfileDraftSchema = z.object(ProfileFieldsShape).superRefine(checkProfileFields)
export type ProfileDraft = z.infer<typeof ProfileDraftSchema>

export const ProfileSettingsSchema = z
  .object({
    schemaVersion: z.literal(PROFILE_SCHEMA_VERSION),
    id: z.string().min(1),
    ...ProfileFieldsShape
  })
  .superRefine(checkProfileFields)
export type ProfileSettings = z.infer<typeof ProfileSettingsSchema>

/**
 * `profile:update` is the one partial-update channel (docs/design/settings.md).
 * The allowlist is deliberately narrow: the language pair is fixed at creation,
 * the connection is app-level, and id/version are owned by main. A strict
 * object makes `l1`, `targetLanguage`, or `provider` a typed error instead of a
 * silently ignored key.
 */
const ProfileUpdateFieldsShape = {
  name: ProfileNameSchema.optional(),
  uiLanguage: UiLanguageSchema.optional(),
  level: LevelRefSchema.optional(),
  scenarios: z.array(ProfileScenarioSchema).optional(),
  /**
   * The written variety is a preference, not part of the fixed pair: `null`
   * resets it to the language's default, and omission leaves it untouched.
   */
  targetVariety: z.union([VarietyIdSchema, z.null()]).optional(),
  /**
   * `null` is 重新查看: the store removes the dismissal. A write without this
   * key leaves the stored dismissal untouched.
   */
  levelSuggestionDismissal: z.union([LevelSuggestionDismissalSchema, z.null()]).optional()
}

export const ProfileUpdateChangesSchema = z.strictObject(ProfileUpdateFieldsShape)
export type ProfileUpdateChanges = z.infer<typeof ProfileUpdateChangesSchema>

export const ProfileUpdatePayloadSchema = z
  .strictObject({
    id: z.string().min(1),
    ...ProfileUpdateFieldsShape
  })
  .refine(
    (value) => Object.entries(value).some(([key, entry]) => key !== 'id' && entry !== undefined),
    {
      message: 'Send at least one profile preference',
      path: []
    }
  )
export type ProfileUpdatePayload = z.infer<typeof ProfileUpdatePayloadSchema>

/** `profiles:list` result: the active profile plus every stored profile. */
export interface ProfileList {
  activeId: string | null
  profiles: ProfileSettings[]
  /** The app-wide Appearance choice; main resolves a missing key to System. */
  appearance: Appearance
}

/** Supported profile language for an OS locale, or null for unsupported scripts. */
export function languageFromLocale(locale: string): LanguageId | null {
  const tag = locale.trim().replace(/_/g, '-')
  const parts = tag.split('-').filter(Boolean)
  const primary = parts[0]?.toLowerCase() ?? ''
  if (!primary) return null

  if (primary === 'zh') {
    const subtags = parts.slice(1).map((part) => part.toLowerCase())
    const traditional =
      subtags.includes('hant') || subtags.some((part) => ['tw', 'hk', 'mo'].includes(part))
    return traditional ? 'zh-Hant' : 'zh-Hans'
  }

  const exact = LANGUAGES.find((language) => language.id.toLowerCase() === tag.toLowerCase())
  if (exact) return exact.id

  return LANGUAGES.find((language) => language.id.toLowerCase() === primary)?.id ?? null
}

/**
 * Editable onboarding defaults (docs/design/onboarding-profiles.md):
 * L1 from the OS locale when supported, else 简体中文; practice language English
 * unless L1 is English, then 简体中文; Chinese interface for a Chinese L1.
 * The level follows the target's scale at its middle band.
 */
export function defaultProfileDraft(osLocale: string): ProfileDraft {
  const l1 = languageFromLocale(osLocale) ?? 'zh-Hans'
  const targetLanguage: LanguageId = l1 === 'en' ? 'zh-Hans' : 'en'

  return {
    name: '',
    l1,
    targetLanguage,
    uiLanguage: isChineseLanguage(l1) ? 'zh-Hans' : 'en',
    level: defaultLevelForLanguage(targetLanguage),
    scenarios: []
  }
}
