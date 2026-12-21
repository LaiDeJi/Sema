import {
  DiscussionOutputSchema,
  DrillGenerationOutputSchema,
  DrillJudgeOutputSchema,
  FeedbackOutputSchema,
  ImprovementOutputSchema,
  RevisionFeedbackOutputSchema,
  SecondOpinionOutputSchema,
  ShadowJudgementSchema,
  TopicGenerationOutputSchema
} from '@sema/shared'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  createObjectStream,
  type ProviderSnapshot,
  type StreamObjectOptionsLike,
  type StreamObjectPartLike
} from './provider'

const snapshot: ProviderSnapshot = {
  name: 'Mock',
  baseUrl: 'https://api.example.com',
  resolvedBaseUrl: null,
  modelId: 'mock-model',
  apiKey: null
}

async function* iterate(parts: StreamObjectPartLike[]): AsyncIterable<StreamObjectPartLike> {
  await Promise.resolve()
  for (const part of parts) yield part
}

async function capturedSchema(schema: z.ZodType): Promise<Record<string, unknown>> {
  let options: StreamObjectOptionsLike | undefined
  const stream = createObjectStream(snapshot, schema, {
    streamObject: (next) => {
      options = next
      return {
        fullStream: iterate([{ type: 'finish', finishReason: 'stop' }]),
        object: Promise.resolve({})
      }
    }
  })
  await stream.stream({
    system: 'system',
    prompt: 'prompt',
    signal: new AbortController().signal,
    onBytes: () => {}
  })
  const wire = options?.schema as { jsonSchema?: Record<string, unknown> } | undefined
  if (!wire?.jsonSchema) throw new Error('no wire schema')
  return wire.jsonSchema
}

function propertiesOf(wire: Record<string, unknown>): Record<string, Record<string, unknown>> {
  return wire.properties as Record<string, Record<string, unknown>>
}

/** Keywords whose value is a map of child schemas (mirrors wire-schema.ts). */
const SCHEMA_MAP_KEYWORDS = new Set([
  'properties',
  'patternProperties',
  'dependentSchemas',
  'definitions',
  '$defs'
])

/** Keywords whose value is one child schema or a list of them (mirrors wire-schema.ts). */
const SCHEMA_KEYWORDS = new Set([
  'items',
  'prefixItems',
  'additionalProperties',
  'unevaluatedProperties',
  'unevaluatedItems',
  'anyOf',
  'allOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
  'contains',
  'propertyNames'
])

/**
 * Every schema node in the wire JSON that declares a `properties` map. Only
 * schema positions are visited, so data-valued keywords (`default`,
 * `examples`, `const`, `enum`) that merely look like schemas are not misread.
 */
function objectNodes(
  value: unknown,
  found: Record<string, unknown>[] = []
): Record<string, unknown>[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return found
  const record = value as Record<string, unknown>
  const properties = record.properties
  if (properties !== null && typeof properties === 'object' && !Array.isArray(properties)) {
    found.push(record)
  }
  for (const [key, child] of Object.entries(record)) {
    if (SCHEMA_MAP_KEYWORDS.has(key)) {
      if (child !== null && typeof child === 'object' && !Array.isArray(child)) {
        for (const entry of Object.values(child as Record<string, unknown>)) {
          objectNodes(entry, found)
        }
      }
    } else if (SCHEMA_KEYWORDS.has(key)) {
      if (Array.isArray(child)) {
        for (const entry of child) objectNodes(entry, found)
      } else {
        objectNodes(child, found)
      }
    }
  }
  return found
}

/**
 * Whether a wire node admits null: a `type` list containing null, or an
 * `anyOf` branch that does (the `{ type: 'null' }` branch is the base case).
 * These are the forms Zod emits for `.nullish()`.
 */
function allowsNull(node: unknown): boolean {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return false
  const record = node as Record<string, unknown>
  const type = record.type
  if (type === 'null' || (Array.isArray(type) && type.includes('null'))) return true
  const branches = record.anyOf
  return Array.isArray(branches) && branches.some(allowsNull)
}

function itemsOf(node: Record<string, unknown>): Record<string, unknown> {
  return node.items as Record<string, unknown>
}

const streamSchemas = {
  feedback: FeedbackOutputSchema,
  revision: RevisionFeedbackOutputSchema,
  improvement: ImprovementOutputSchema,
  discussion: DiscussionOutputSchema,
  shadow: ShadowJudgementSchema,
  secondOpinion: SecondOpinionOutputSchema,
  drillGeneration: DrillGenerationOutputSchema,
  drillJudge: DrillJudgeOutputSchema,
  topics: TopicGenerationOutputSchema
}

describe('createObjectStream wire schema', () => {
  it('strips string maxLength but keeps minLength and maxItems', async () => {
    const schema = z
      .object({
        title: z.string().trim().min(1).max(1200),
        rows: z
          .array(
            z
              .object({
                text: z.string().min(1).max(500),
                gloss: z.string().max(500)
              })
              .strict()
          )
          .max(3)
      })
      .strict()

    const wire = await capturedSchema(schema)
    expect(JSON.stringify(wire)).not.toContain('maxLength')
    const properties = propertiesOf(wire)
    expect(properties.title).toMatchObject({ type: 'string', minLength: 1 })
    const rows = properties.rows!
    expect(rows).toMatchObject({ type: 'array', maxItems: 3 })
    expect(rows.additionalProperties).toBeUndefined()
    expect((rows.items as Record<string, unknown>).additionalProperties).toBe(false)
    expect(wire.additionalProperties).toBe(false)
    expect(wire.required).toEqual(['title', 'rows'])
  })

  it('removes maxLength from every shared streaming schema', async () => {
    for (const schema of Object.values(streamSchemas)) {
      const wire = await capturedSchema(schema)
      expect(JSON.stringify(wire), 'maxLength must never reach the wire').not.toContain('maxLength')
    }
  })

  it('lists every property in required for every object in every streaming schema', async () => {
    for (const [name, schema] of Object.entries(streamSchemas)) {
      const wire = await capturedSchema(schema)
      const nodes = objectNodes(wire)
      expect(nodes.length, name).toBeGreaterThan(0)
      for (const node of nodes) {
        const keys = Object.keys(node.properties as Record<string, unknown>)
        // Declaration order, so the wire `required` list is deterministic.
        expect(node.required, name).toEqual(keys)
      }
    }
  })

  it('completes required for a custom object with optional fields', async () => {
    const wire = await capturedSchema(
      z
        .object({
          title: z.string(),
          note: z.string().nullish(),
          ids: z.array(z.string()).default([])
        })
        .strict()
    )
    expect(wire.required).toEqual(['title', 'note', 'ids'])
    expect(allowsNull(propertiesOf(wire).note)).toBe(true)
  })

  it('allows null for the optional fields in revision, topics, and second opinion', async () => {
    const revision = await capturedSchema(RevisionFeedbackOutputSchema)
    expect(propertiesOf(revision).resolvedIssueIds).toMatchObject({ type: 'array' })
    const revisionIssue = itemsOf(propertiesOf(revision).issues!)
    expect(allowsNull(propertiesOf(revisionIssue).priorIssueId)).toBe(true)

    const secondOpinion = await capturedSchema(SecondOpinionOutputSchema)
    expect(allowsNull(propertiesOf(secondOpinion).reasonL1)).toBe(true)

    const topics = await capturedSchema(TopicGenerationOutputSchema)
    const candidate = itemsOf(propertiesOf(topics).candidates!)
    expect(allowsNull(propertiesOf(candidate).scenarioId)).toBe(true)
  })

  it('leaves data-valued keywords that look like schemas untouched', async () => {
    const wire = await capturedSchema(
      z
        .object({
          v: z
            .string()
            .max(5)
            .meta({ examples: [{ type: 'object' }] }),
          d: z.any().default({ type: 'object', properties: { leaked: { type: 'string' } } })
        })
        .strict()
    )
    const properties = propertiesOf(wire)
    expect(properties.v?.examples).toEqual([{ type: 'object' }])
    // Data is not a schema: strict-complete `required` must not be injected.
    expect(properties.d?.default).toEqual({
      type: 'object',
      properties: { leaked: { type: 'string' } }
    })
  })

  it('keeps a property literally named maxLength intact', async () => {
    const wire = await capturedSchema(z.object({ maxLength: z.string().max(10) }).strict())
    const properties = propertiesOf(wire)
    expect(properties.maxLength).toMatchObject({ type: 'string' })
    expect(properties.maxLength?.maxLength).toBeUndefined()
  })
})
