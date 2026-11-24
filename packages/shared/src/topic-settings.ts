import { defaultVarietyFor, varietyById, type LanguageId, type VarietyId } from './languages'
import type { LevelRef } from './levels'
import type { ProfileScenario } from './profile'
import type { TopicBasis } from './topics'

/**
 * The profile fields that shape one topic batch. The comparison ignores
 * UI-only preferences (name, interface language) and the app-level model
 * connection: changing those never invalidates saved topics.
 */
export interface TopicGenerationSettings {
  l1: LanguageId
  targetLanguage: LanguageId
  targetVariety?: VarietyId
  level: LevelRef
  scenarios: readonly ProfileScenario[]
}

/**
 * The written variety a batch is generated in: the stored one when it belongs
 * to the target language, else that language's default. Languages without a
 * curated variety list resolve to undefined.
 */
export function resolveTargetVariety(
  targetLanguage: LanguageId,
  targetVariety?: VarietyId
): VarietyId | undefined {
  if (targetVariety !== undefined && varietyById(targetVariety).language === targetLanguage) {
    return targetVariety
  }
  return defaultVarietyFor(targetLanguage)?.id
}

/** Canonical, order-sensitive key for the inputs that shape generated prose. */
function topicGenerationSettingsKey(settings: TopicGenerationSettings): string {
  return JSON.stringify({
    l1: settings.l1,
    targetLanguage: settings.targetLanguage,
    targetVariety: resolveTargetVariety(settings.targetLanguage, settings.targetVariety) ?? null,
    level: { framework: settings.level.framework, level: settings.level.level },
    scenarios: settings.scenarios.map((scenario) =>
      scenario.kind === 'preset'
        ? { kind: 'preset', id: scenario.id }
        : { kind: 'custom', text: scenario.text }
    )
  })
}

export function topicGenerationSettingsChanged(
  left: TopicGenerationSettings,
  right: TopicGenerationSettings
): boolean {
  return topicGenerationSettingsKey(left) !== topicGenerationSettingsKey(right)
}

/** A saved batch answers the current profile only while these inputs match. */
export function topicBasisMatchesSettings(
  basis: TopicBasis,
  settings: TopicGenerationSettings
): boolean {
  return (
    topicGenerationSettingsKey({
      l1: basis.l1,
      targetLanguage: basis.targetLanguage,
      ...(basis.targetVariety !== undefined ? { targetVariety: basis.targetVariety } : {}),
      level: basis.level,
      scenarios: basis.scenarios
    }) === topicGenerationSettingsKey(settings)
  )
}
