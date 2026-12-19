import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Release-time snapshot of reasoning-effort metadata from models.dev.
 *
 * Usage: node scripts/sync-model-efforts.ts [apiJsonPathOrUrl]
 *
 * Defaults to https://models.dev/api.json. The output is the compact module
 * `packages/shared/src/model-effort-snapshot.ts`; Sema never fetches
 * models.dev at runtime (ADR-0009). Only what Sema consumes is kept: the
 * reasoning flag, declared effort ids (excluding the `default` sentinel),
 * and the explicit canonical model id when it differs from the implicit
 * `provider/model` form. Effort sets are interned so repeated lists appear
 * once. Run this to refresh the snapshot, review the diff, and commit the
 * generated module with its provenance header.
 */
const SOURCE_URL = 'https://models.dev/api.json'
const OUTPUT_PATH = join(
  import.meta.dirname,
  '..',
  'packages',
  'shared',
  'src',
  'model-effort-snapshot.ts'
)

interface SnapshotModel {
  id: string
  reasoning: boolean
  efforts: string[]
  canonicalId?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Codepoint order, so regeneration is byte-stable across ICU locales. */
function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function effortValuesOf(model: Record<string, unknown>): string[] {
  const options = model['reasoning_options']
  if (!Array.isArray(options)) return []
  for (const option of options) {
    if (!isRecord(option) || option['type'] !== 'effort') continue
    const values = option['values']
    // A malformed option is skipped, never partially guessed; a later
    // well-formed effort option may still declare the values. This mirrors
    // the probe parser in `model-efforts.ts`.
    if (!Array.isArray(values) || !values.every((value) => typeof value === 'string')) continue
    const efforts: string[] = []
    for (const value of values) {
      const trimmed = value.trim()
      if (
        trimmed === '' ||
        trimmed.toLowerCase() === 'default' ||
        trimmed.length > 64 ||
        efforts.includes(trimmed)
      ) {
        continue
      }
      efforts.push(trimmed)
    }
    return efforts
  }
  return []
}

function modelsOf(providerId: string, provider: Record<string, unknown>): SnapshotModel[] {
  const models = provider['models']
  if (!isRecord(models)) return []
  const result: SnapshotModel[] = []
  const seenIds = new Set<string>()
  for (const [key, raw] of Object.entries(models)) {
    if (!isRecord(raw)) continue
    const id = (typeof raw['id'] === 'string' && raw['id'].trim() !== '' ? raw['id'] : key)
      .trim()
      .toLowerCase()
    // Lower-casing can collide distinct catalog keys; the first entry wins
    // so the snapshot never carries duplicate model ids for one provider.
    if (id === '' || seenIds.has(id)) continue
    seenIds.add(id)
    const reasoning = raw['reasoning'] === true
    const efforts = reasoning ? effortValuesOf(raw) : []
    const canonicalRaw = raw['canonical_model_id']
    const canonical =
      typeof canonicalRaw === 'string' && canonicalRaw.trim() !== ''
        ? canonicalRaw.trim().toLowerCase()
        : undefined
    result.push({
      id,
      reasoning,
      efforts,
      // The implicit canonical form is `${provider}/${id}`; only an explicit
      // canonical that differs from it needs storing.
      ...(canonical !== undefined && canonical !== `${providerId}/${id}`
        ? { canonicalId: canonical }
        : {})
    })
  }
  result.sort((a, b) => compareStrings(a.id, b.id))
  return result
}

async function loadCatalog(source: string): Promise<unknown> {
  if (/^https?:\/\//iu.test(source)) {
    const response = await fetch(source)
    if (!response.ok) throw new Error(`sync-model-efforts: ${source} answered ${response.status}`)
    return response.json()
  }
  return JSON.parse(await readFile(source, 'utf8')) as unknown
}

const source = process.argv[2] ?? SOURCE_URL
const catalog = await loadCatalog(source)
if (!isRecord(catalog)) throw new Error('sync-model-efforts: catalog is not a JSON object')

const generatedAt = new Date().toISOString().slice(0, 10)
const providerIds = Object.keys(catalog).sort(compareStrings)

// Intern effort sets: index 0 is always the empty set (non-reasoning and
// toggle/budget-only entries share it; the reasoning flag keeps them apart).
const setIndexByKey = new Map<string, number>([['', 0]])
const effortSets: string[][] = [[]]
function effortSetIndex(efforts: readonly string[]): number {
  const key = efforts.join('\u0000')
  const existing = setIndexByKey.get(key)
  if (existing !== undefined) return existing
  const index = effortSets.length
  setIndexByKey.set(key, index)
  effortSets.push([...efforts])
  return index
}

const providerBlocks: string[] = []
let modelCount = 0
let providerCount = 0
for (const providerId of providerIds) {
  const provider = catalog[providerId]
  if (!isRecord(provider)) continue
  const models = modelsOf(providerId.toLowerCase(), provider)
  if (models.length === 0) continue
  providerCount += 1
  modelCount += models.length
  const entries = models.map((model) => {
    const canonical =
      model.canonicalId !== undefined ? `, ${JSON.stringify(model.canonicalId)}` : ''
    return `    [${JSON.stringify(model.id)}, ${effortSetIndex(model.efforts)}, ${model.reasoning ? 1 : 0}${canonical}],`
  })
  providerBlocks.push(`  ${JSON.stringify(providerId.toLowerCase())}: [`)
  providerBlocks.push(...entries)
  providerBlocks.push('  ],')
}

const lines = [
  '// Generated by scripts/sync-model-efforts.ts. Do not edit by hand; regenerate and review the diff.',
  `// Source: ${SOURCE_URL} (MIT). Generated at release time; Sema never fetches it at runtime.`,
  '',
  'export interface ModelEffortSnapshotMeta {',
  '  readonly source: string',
  '  readonly generatedAt: string',
  '  readonly license: string',
  '  readonly attribution: string',
  '}',
  '',
  'export const MODEL_EFFORT_SNAPSHOT_META: ModelEffortSnapshotMeta = {',
  `  source: ${JSON.stringify(SOURCE_URL)},`,
  `  generatedAt: ${JSON.stringify(generatedAt)},`,
  "  license: 'MIT',",
  "  attribution: 'models.dev (MIT)'",
  '}',
  '',
  '/** Interned effort-id sets; index 0 is the empty set. Entry tuples reference these by index. */',
  'export const MODEL_EFFORT_SETS: readonly (readonly string[])[] = ['
]
for (const set of effortSets) {
  lines.push(`  [${set.map((value) => JSON.stringify(value)).join(', ')}],`)
}
lines.push(
  ']',
  '',
  '/** [modelId (lower-cased), effortSetIndex, reasoning (1/0), explicit canonicalId?], keyed by models.dev provider id. */',
  'export type ModelEffortSnapshotEntry = readonly [',
  '  modelId: string,',
  '  effortSetIndex: number,',
  '  reasoning: 0 | 1,',
  '  canonicalId?: string',
  ']',
  '',
  'export const MODEL_EFFORT_PROVIDERS: Readonly<Record<string, readonly ModelEffortSnapshotEntry[]>> = {'
)
lines.push(...providerBlocks)
lines.push('}')

const contents = `${lines.join('\n')}\n`
const tempPath = `${OUTPUT_PATH}.tmp-${process.pid}`
try {
  await writeFile(tempPath, contents, 'utf8')
  await rename(tempPath, OUTPUT_PATH)
} catch (error) {
  await rm(tempPath, { force: true })
  throw error
}
console.log(
  `sync-model-efforts: wrote ${OUTPUT_PATH} (${providerCount} providers, ${modelCount} models, ${effortSets.length} effort sets, generatedAt ${generatedAt})`
)
