import { z } from 'zod'

/** UI languages shipped in v1. Profile-scoped; defaults come from the profile. */
export const UI_LANGUAGES = ['en', 'zh-CN'] as const
export type UiLanguage = (typeof UI_LANGUAGES)[number]

/** Coarse self-selected level band. Feedback may estimate a level, but it never overrides this. */
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type CefrLevel = (typeof CEFR_LEVELS)[number]

/** Non-secret provider settings. API keys live in Electron safeStorage, never here. */
export const ProviderConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  baseUrl: z.url(),
  modelId: z.string()
})
export type ProviderConfig = z.infer<typeof ProviderConfigSchema>

export const ProfileSettingsSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** First language — explanations are written in this language. */
  l1: z.string(),
  /** The single target language this profile practices. */
  targetLanguage: z.string(),
  uiLanguage: z.enum(UI_LANGUAGES),
  level: z.enum(CEFR_LEVELS),
  /** Writing scenarios shown when generating practice topics. */
  scenarios: z.array(z.string()),
  provider: ProviderConfigSchema.nullable()
})
export type ProfileSettings = z.infer<typeof ProfileSettingsSchema>
