import { z } from 'zod'

/**
 * The six scenario presets offered when creating a profile (docs/design/
 * onboarding-profiles.md). Custom free-text scenarios are profile data, not
 * part of this preset catalog; labels follow the UI language.
 */
export const SCENARIO_IDS = ['daily', 'email', 'opinion', 'travel', 'story', 'chart'] as const
export type ScenarioId = (typeof SCENARIO_IDS)[number]

export const ScenarioIdSchema = z.enum(SCENARIO_IDS)

export const ScenarioSchema = z.object({
  id: z.enum(SCENARIO_IDS),
  label: z.object({ zh: z.string().min(1), en: z.string().min(1) })
})
export type Scenario = z.infer<typeof ScenarioSchema>

export const SCENARIOS: readonly Scenario[] = [
  { id: 'daily', label: { zh: '日常记叙', en: 'Everyday story' } },
  { id: 'email', label: { zh: '工作邮件', en: 'Work email' } },
  { id: 'opinion', label: { zh: '观点议论', en: 'Opinion essay' } },
  { id: 'travel', label: { zh: '旅行随笔', en: 'Travel notes' } },
  { id: 'story', label: { zh: '故事创作', en: 'Short story' } },
  { id: 'chart', label: { zh: '图表描述', en: 'Chart description' } }
]

const scenarioByIdMap = new Map(SCENARIOS.map((scenario) => [scenario.id, scenario]))

export function scenarioById(id: ScenarioId): Scenario {
  const scenario = scenarioByIdMap.get(id)
  if (!scenario) throw new Error(`Unknown scenario id: ${id}`)
  return scenario
}
