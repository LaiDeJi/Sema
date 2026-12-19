import { z } from 'zod'
import { MODEL_EFFORT_PROVIDERS, MODEL_EFFORT_SETS } from './model-effort-snapshot'
import { findPresetByBaseUrl, presetById } from './presets'

export { MODEL_EFFORT_SNAPSHOT_META, type ModelEffortSnapshotMeta } from './model-effort-snapshot'

/**
 * A provider-defined reasoning-effort id, carried verbatim. Known ids get a
 * localized label; an id the app does not recognize is displayed as written,
 * so a provider may introduce values ahead of this bundle.
 */
export const ReasoningEffortSchema = z.string().trim().min(1)
export type ReasoningEffort = z.infer<typeof ReasoningEffortSchema>

/** Effort ids with a translated label in the shipped locale bundles. */
export const KNOWN_EFFORT_IDS = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max'
] as const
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

/**
 * The effort ids offered for a model with no known capability entry. An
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
 * What the resolver may consult beyond the model id itself. `baseUrl` derives
 * a models.dev provider identity through the Sema preset rows; `providerId`
 * names that identity directly (a Sema preset id or a models.dev provider
 * id). `endpointEfforts` is the exact-id map a `/models` probe reported.
 */
export interface ModelEffortResolutionContext {
  baseUrl?: string | null
  providerId?: string | null
  endpointEfforts?: Readonly<Record<string, readonly string[]>> | null
}

export type ModelEffortResolutionSource =
  'endpoint' | 'provider' | 'canonical' | 'bare' | 'fallback'

export interface ResolvedModelEffortCapability extends ModelEffortCapability {
  source: ModelEffortResolutionSource
}

/**
 * Sema preset id → models.dev provider id(s). Local runtimes are deliberately
 * absent: a local server serves whatever the user loaded, so its catalog
 * names must not borrow a cloud provider's capability entry. Identity still
 * falls through to the unambiguous canonical/bare tiers.
 */
const PRESET_MODELS_DEV_PROVIDER_IDS: Readonly<Record<string, readonly string[]>> = {
  openai: ['openai'],
  anthropic: ['anthropic'],
  google: ['google'],
  deepseek: ['deepseek'],
  glm: ['zhipuai'],
  zai: ['zai'],
  qwen: ['alibaba-cn'],
  'qwen-intl': ['alibaba'],
  kimi: ['moonshotai-cn'],
  'kimi-intl': ['moonshotai'],
  mistral: ['mistral'],
  xai: ['xai'],
  cohere: ['cohere'],
  openrouter: ['openrouter'],
  'opencode-go': ['opencode-go'],
  opencode: ['opencode'],
  siliconflow: ['siliconflow-cn', 'siliconflow'],
  groq: ['groq'],
  fireworks: ['fireworks-ai'],
  deepinfra: ['deepinfra'],
  together: ['togetherai'],
  cerebras: ['cerebras'],
  nvidia: ['nvidia'],
  novita: ['novita-ai'],
  minimax: ['minimax'],
  sambanova: ['sambanova'],
  huggingface: ['huggingface'],
  upstage: ['upstage']
}

/**
 * The models.dev provider ids a connection base URL derives, via the preset
 * row that owns the URL. A custom proxy host derives none; resolution then
 * relies on endpoint-reported efforts and the canonical/bare tiers.
 */
export function modelsDevProviderIdsForBaseUrl(
  baseUrl: string | null | undefined
): readonly string[] {
  if (!baseUrl) return []
  const preset = findPresetByBaseUrl(baseUrl)
  if (!preset) return []
  return PRESET_MODELS_DEV_PROVIDER_IDS[preset.id] ?? []
}

function providerIdsOf(context: ModelEffortResolutionContext | undefined): readonly string[] {
  if (context?.providerId) {
    const id = context.providerId.trim().toLowerCase()
    if (id === '') return []
    // A Sema preset id expands to its models.dev provider id(s); a preset
    // with no mapping (the local runtimes) derives none rather than
    // borrowing its raw id as a models.dev provider. Anything else is
    // already a models.dev provider id.
    return PRESET_MODELS_DEV_PROVIDER_IDS[id] ?? (presetById(id) ? [] : [id])
  }
  return modelsDevProviderIdsForBaseUrl(context?.baseUrl)
}

interface IndexedSnapshotEntry {
  providerId: string
  modelId: string
  capability: ModelEffortCapability
  canonicalId?: string
}

const byProvider = new Map<string, Map<string, IndexedSnapshotEntry[]>>()
const byProviderCanonical = new Map<string, Map<string, IndexedSnapshotEntry[]>>()
const byCanonical = new Map<string, IndexedSnapshotEntry[]>()
const byBareId = new Map<string, IndexedSnapshotEntry[]>()

function addToIndex(
  index: Map<string, IndexedSnapshotEntry[]>,
  key: string,
  entry: IndexedSnapshotEntry
): void {
  const existing = index.get(key)
  if (existing) {
    if (!existing.includes(entry)) existing.push(entry)
  } else {
    index.set(key, [entry])
  }
}

function bareIdOf(id: string): string {
  return id.slice(id.lastIndexOf('/') + 1)
}

for (const [providerId, entries] of Object.entries(MODEL_EFFORT_PROVIDERS)) {
  const providerKey = providerId.toLowerCase()
  const byModel = new Map<string, IndexedSnapshotEntry[]>()
  const byCanonicalForm = new Map<string, IndexedSnapshotEntry[]>()
  byProvider.set(providerKey, byModel)
  byProviderCanonical.set(providerKey, byCanonicalForm)
  for (const [modelId, effortSetIndex, reasoning, canonicalId] of entries) {
    const entry: IndexedSnapshotEntry = {
      providerId: providerKey,
      modelId,
      capability: {
        reasoning: reasoning === 1,
        efforts: MODEL_EFFORT_SETS[effortSetIndex] ?? []
      },
      ...(canonicalId !== undefined ? { canonicalId } : {})
    }
    // Duplicate model ids or canonical forms within one provider keep every
    // entry; resolution falls through unless they all agree (ADR-0009:
    // conflicting entries fall back rather than guess).
    addToIndex(byModel, modelId, entry)
    const canonicalForms = new Set([
      `${providerKey}/${modelId}`,
      ...(canonicalId ? [canonicalId] : [])
    ])
    for (const form of canonicalForms) {
      addToIndex(byCanonicalForm, form, entry)
      addToIndex(byCanonical, form, entry)
    }
    addToIndex(byBareId, bareIdOf(modelId), entry)
    if (canonicalId !== undefined) addToIndex(byBareId, bareIdOf(canonicalId), entry)
  }
}

function capabilityKey(capability: ModelEffortCapability): string {
  return `${capability.reasoning ? 1 : 0}:${capability.efforts.join('\u0000')}`
}

/** The one capability every entry agrees on, or null when they conflict. */
function unambiguousCapability(
  entries: readonly IndexedSnapshotEntry[]
): ModelEffortCapability | null {
  if (entries.length === 0) return null
  const first = entries[0]!.capability
  const key = capabilityKey(first)
  return entries.every((entry) => capabilityKey(entry.capability) === key) ? first : null
}

function sanitizedEffortList(values: readonly unknown[]): string[] | null {
  const result: string[] = []
  for (const value of values) {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    // An over-long id makes the whole list unreported: writers must never
    // persist an entry their own load schema would reject (ADR-0009 bounds).
    if (trimmed.length > ENDPOINT_EFFORT_MAX_ID_LENGTH) return null
    // `default` is the provider-default sentinel, already the picker's empty
    // choice; it is never an offerable id (ADR-0009).
    if (trimmed === '' || trimmed.toLowerCase() === 'default' || result.includes(trimmed)) continue
    result.push(trimmed)
  }
  return result
}

function endpointCapability(
  modelId: string,
  endpointEfforts: Readonly<Record<string, readonly string[]>> | null | undefined
): ModelEffortCapability | null {
  if (!endpointEfforts) return null
  // Endpoint efforts key off the exact model id the probe reported (ADR-0009).
  const raw: readonly string[] | undefined = endpointEfforts[modelId]
  if (raw === undefined || !Array.isArray(raw)) return null
  const efforts = sanitizedEffortList(raw)
  // A list of only the `default` sentinel declares no offerable id; treat it
  // as unreported rather than as a known empty capability.
  if (efforts === null || (efforts.length === 0 && raw.length > 0)) return null
  return { reasoning: true, efforts }
}

/**
 * Resolve a model's effort capability with connection context. Precedence:
 * endpoint-reported efforts for the exact model id; an exact provider-scoped
 * snapshot entry (provider derived from the connection); an unambiguous
 * canonical (`provider/model`) snapshot match; an unambiguous bare-id match;
 * finally the generic low/medium/high fallback. Conflicting snapshot entries
 * fall through rather than guess.
 */
export function resolveModelEffortCapability(
  modelId: string,
  context?: ModelEffortResolutionContext
): ResolvedModelEffortCapability {
  const trimmed = modelId.trim()
  const lower = trimmed.toLowerCase()
  if (trimmed !== '') {
    const endpoint = endpointCapability(trimmed, context?.endpointEfforts)
    if (endpoint) return { ...endpoint, source: 'endpoint' }

    const providerIds = providerIdsOf(context)
    for (const providerId of providerIds) {
      // An exact entry under this provider (the bare id, or the provider's
      // own canonical form) counts; a foreign prefix never strips down to
      // this provider's bare entry.
      const exact = unambiguousCapability(byProvider.get(providerId)?.get(lower) ?? [])
      if (exact) return { ...exact, source: 'provider' }
      const canonical = unambiguousCapability(byProviderCanonical.get(providerId)?.get(lower) ?? [])
      if (canonical) return { ...canonical, source: 'provider' }
    }

    const canonical = unambiguousCapability(byCanonical.get(lower) ?? [])
    if (canonical) return { ...canonical, source: 'canonical' }

    const bare = unambiguousCapability(byBareId.get(bareIdOf(lower)) ?? [])
    if (bare) return { ...bare, source: 'bare' }
  }
  return { reasoning: true, efforts: FALLBACK_EFFORT_IDS, source: 'fallback' }
}

/**
 * The known capability for a model, or null when resolution reaches the
 * generic fallback (the model is unknown, or snapshot entries conflict).
 */
export function modelEffortCapability(
  modelId: string,
  context?: ModelEffortResolutionContext
): ModelEffortCapability | null {
  const resolved = resolveModelEffortCapability(modelId, context)
  if (resolved.source === 'fallback') return null
  return { reasoning: resolved.reasoning, efforts: resolved.efforts }
}

/** Effort ids the picker offers for this model; empty hides the picker. */
export function effortIdsForModel(
  modelId: string,
  context?: ModelEffortResolutionContext
): readonly string[] {
  const resolved = resolveModelEffortCapability(modelId, context)
  return resolved.reasoning ? resolved.efforts : []
}

/**
 * Whether a saved effort survives a switch to `modelId`. Unknown models keep
 * provider-defined ids; a known model drops an id it does not declare, back
 * to the provider default.
 */
export function effortFitsModel(
  effort: string,
  modelId: string,
  context?: ModelEffortResolutionContext
): boolean {
  // The provider-default sentinel is never a declared id to preserve.
  if (effort.trim().toLowerCase() === 'default') return false
  const resolved = resolveModelEffortCapability(modelId, context)
  if (resolved.source === 'fallback') return true
  if (!resolved.reasoning) return false
  return resolved.efforts.includes(effort)
}

/** The app-wide effort persisted in a connection's `providerOptions`. */
export function reasoningEffortOf(
  providerOptions: Readonly<Record<string, unknown>> | undefined
): ReasoningEffort | undefined {
  const value = providerOptions?.['reasoningEffort']
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  // A hand-written `default` sentinel means provider default, never an offer.
  return trimmed === '' || trimmed.toLowerCase() === 'default' ? undefined : trimmed
}

/**
 * Bounds for endpoint-reported effort maps persisted beside the model
 * catalog. Writers sanitize to these bounds; the connection schema enforces
 * them on load.
 */
export const ENDPOINT_EFFORT_MAX_MODELS = 1000
export const ENDPOINT_EFFORT_MAX_PER_MODEL = 16
export const ENDPOINT_EFFORT_MAX_ID_LENGTH = 64
export const ENDPOINT_EFFORT_MAX_MODEL_ID_LENGTH = 256

/**
 * Validate and bound an endpoint-reported effort map from untrusted data
 * (a probe payload or a draft crossing IPC). Keys are trimmed model ids;
 * values keep only string ids (the `default` sentinel, blanks, and
 * duplicates drop out). A non-array value, a non-string member, an
 * over-long id, or an over-long list makes that entry unreported rather
 * than guessed. An explicit empty list survives as a declared no-options
 * entry, but a list holding only `default`/blank ids drops out entirely:
 * it reported no offerable id, so it stays unreported downstream instead
 * of flipping to declared-empty once persisted. When `allowedModelIds`
 * is given, only those models keep entries.
 */
export function sanitizeEndpointEfforts(
  input: unknown,
  allowedModelIds?: ReadonlySet<string> | readonly string[]
): Record<string, string[]> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const allowed =
    allowedModelIds === undefined
      ? null
      : new Set(
          [...allowedModelIds].map((modelId) => modelId.trim()).filter((modelId) => modelId !== '')
        )
  const result: Record<string, string[]> = {}
  for (const [rawKey, rawValue] of Object.entries(input as Record<string, unknown>)) {
    const modelId = rawKey.trim()
    if (modelId === '' || modelId.length > ENDPOINT_EFFORT_MAX_MODEL_ID_LENGTH) continue
    if (allowed !== null && !allowed.has(modelId)) continue
    if (!Array.isArray(rawValue)) continue
    const efforts = sanitizedEffortList(rawValue)
    if (efforts === null || efforts.length > ENDPOINT_EFFORT_MAX_PER_MODEL) continue
    if (efforts.length === 0 && rawValue.length > 0) continue
    result[modelId] = efforts
    if (Object.keys(result).length >= ENDPOINT_EFFORT_MAX_MODELS) break
  }
  return result
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * The first explicitly reported effort list on one `/models` entry, or null
 * when the entry reports none. OpenRouter-style `reasoning.supported_efforts`
 * leads; generic `supported_efforts` / `reasoning_efforts` / `efforts`,
 * a nested `capabilities.reasoning` object, and models.dev-style
 * `reasoning_options` effort values follow. Null, absent, or non-string
 * members are unknown — a boolean `reasoning` flag alone never invents a
 * list.
 */
function explicitEffortList(entry: Record<string, unknown>): readonly string[] | null {
  const reasoning = isRecord(entry['reasoning']) ? entry['reasoning'] : null
  const capabilities = entry['capabilities']
  const capabilityReasoning =
    isRecord(capabilities) && isRecord(capabilities['reasoning']) ? capabilities['reasoning'] : null
  const candidates: unknown[] = [
    reasoning?.['supported_efforts'],
    reasoning?.['efforts'],
    entry['supported_efforts'],
    entry['reasoning_efforts'],
    entry['efforts'],
    capabilityReasoning?.['supported_efforts'],
    capabilityReasoning?.['efforts']
  ]
  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue
    if (candidate.every((value) => typeof value === 'string')) return candidate
    // A malformed list is unreported, not partially guessed; a later
    // candidate may still declare the efforts explicitly.
  }
  const options = entry['reasoning_options']
  if (Array.isArray(options)) {
    for (const option of options) {
      if (!isRecord(option) || option['type'] !== 'effort') continue
      const values = option['values']
      if (Array.isArray(values) && values.every((value) => typeof value === 'string')) {
        return values
      }
    }
  }
  return null
}

/**
 * Endpoint-reported efforts keyed by the model id each `/models` entry
 * carries, using the probe's own id selection (`id`, then `name`, then
 * `model`). The first entry for a model wins. The result is sanitized to
 * the persisted-map bounds.
 */
export function endpointEffortsFromEntries(entries: readonly unknown[]): Record<string, string[]> {
  const reported: Record<string, unknown> = {}
  for (const entry of entries) {
    if (!isRecord(entry)) continue
    const rawId = entry['id'] ?? entry['name'] ?? entry['model']
    if (typeof rawId !== 'string' || rawId.trim() === '') continue
    const modelId = rawId.trim()
    if (modelId in reported) continue
    const efforts = explicitEffortList(entry)
    if (efforts === null) continue
    reported[modelId] = efforts
    if (Object.keys(reported).length >= ENDPOINT_EFFORT_MAX_MODELS) break
  }
  return sanitizeEndpointEfforts(reported)
}
