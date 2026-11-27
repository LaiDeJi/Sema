import { z } from 'zod'

/**
 * A provider-defined reasoning-effort id, carried verbatim. Known ids get a
 * localized label; an id the app does not recognize is displayed as written,
 * so a provider may introduce values ahead of this bundle.
 */
export const ReasoningEffortSchema = z.string().trim().min(1)
export type ReasoningEffort = z.infer<typeof ReasoningEffortSchema>

/** Effort ids with a translated label in the shipped locale bundles. */
export const KNOWN_EFFORT_IDS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type KnownEffortId = (typeof KNOWN_EFFORT_IDS)[number]

const KNOWN_EFFORTS = new Set<string>(KNOWN_EFFORT_IDS)

export function isKnownEffortId(id: string): id is KnownEffortId {
  return KNOWN_EFFORTS.has(id)
}

/** The i18n key for a translated label, or null to render the id verbatim. */
export function effortLabelKey(id: string): string | null {
  return isKnownEffortId(id) ? `connection.effort.${id}` : null
}

const BASIC_EFFORT_IDS: readonly string[] = ['low', 'medium', 'high']
const GPT5_EFFORT_IDS: readonly string[] = ['minimal', ...BASIC_EFFORT_IDS]
const NO_EFFORT_IDS: readonly string[] = []

/**
 * The effort ids offered for a model with no bundled capability entry. An
 * unknown model/catalog id is never assumed to be non-reasoning.
 */
export const FALLBACK_EFFORT_IDS: readonly string[] = BASIC_EFFORT_IDS

export interface ModelEffortCapability {
  /** A known model that cannot reason has no effort control at all. */
  reasoning: boolean
  /** The exact ids the model declares, when `reasoning` is true. */
  efforts: readonly string[]
}

/**
 * Bundled capability table, keyed by exact trimmed/lower-cased model id.
 * It is deliberately small: a wrong guess is worse than the generic fallback,
 * so only well-known ids are listed. Anything else is "unknown" and keeps the
 * low/medium/high picker plus any provider-defined id already configured.
 */
const MODEL_CAPABILITIES: Readonly<Record<string, ModelEffortCapability>> = {
  o1: { reasoning: true, efforts: BASIC_EFFORT_IDS },
  'o1-mini': { reasoning: true, efforts: BASIC_EFFORT_IDS },
  'o1-pro': { reasoning: true, efforts: BASIC_EFFORT_IDS },
  o3: { reasoning: true, efforts: BASIC_EFFORT_IDS },
  'o3-mini': { reasoning: true, efforts: BASIC_EFFORT_IDS },
  'o3-pro': { reasoning: true, efforts: BASIC_EFFORT_IDS },
  'o4-mini': { reasoning: true, efforts: BASIC_EFFORT_IDS },
  'gpt-5': { reasoning: true, efforts: GPT5_EFFORT_IDS },
  'gpt-5-mini': { reasoning: true, efforts: GPT5_EFFORT_IDS },
  'gpt-5-nano': { reasoning: true, efforts: GPT5_EFFORT_IDS },
  'gpt-4o': { reasoning: false, efforts: NO_EFFORT_IDS },
  'gpt-4o-mini': { reasoning: false, efforts: NO_EFFORT_IDS },
  'gpt-4.1': { reasoning: false, efforts: NO_EFFORT_IDS },
  'gpt-4.1-mini': { reasoning: false, efforts: NO_EFFORT_IDS },
  'gpt-4.1-nano': { reasoning: false, efforts: NO_EFFORT_IDS }
}

/** The bundled entry for a model id, or null when the id is unknown. */
export function modelEffortCapability(modelId: string): ModelEffortCapability | null {
  return MODEL_CAPABILITIES[modelId.trim().toLowerCase()] ?? null
}

/** Effort ids the picker offers for this model; empty hides the picker. */
export function effortIdsForModel(modelId: string): readonly string[] {
  const capability = modelEffortCapability(modelId)
  if (capability === null) return FALLBACK_EFFORT_IDS
  return capability.reasoning ? capability.efforts : []
}

/**
 * Whether a saved effort survives a switch to `modelId`. Unknown models keep
 * provider-defined ids; a known model drops an id it does not declare, back to
 * the provider default.
 */
export function effortFitsModel(effort: string, modelId: string): boolean {
  const capability = modelEffortCapability(modelId)
  if (capability === null) return true
  if (!capability.reasoning) return false
  return capability.efforts.includes(effort)
}

/** The app-wide effort persisted in a connection's `providerOptions`. */
export function reasoningEffortOf(
  providerOptions: Readonly<Record<string, unknown>> | undefined
): ReasoningEffort | undefined {
  const value = providerOptions?.['reasoningEffort']
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}
