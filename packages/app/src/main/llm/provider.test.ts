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

  it('leaves data-valued keywords that look like schemas untouched', async () => {
    const wire = await capturedSchema(
      z
        .object({
          v: z
            .string()
            .max(5)
            .meta({ examples: [{ type: 'object' }] }),
          d: z.any().default({ type: 'object' })
        })
        .strict()
    )
    const properties = propertiesOf(wire)
    expect(properties.v?.examples).toEqual([{ type: 'object' }])
    expect(properties.d?.default).toEqual({ type: 'object' })
  })

  it('keeps a property literally named maxLength intact', async () => {
    const wire = await capturedSchema(z.object({ maxLength: z.string().max(10) }).strict())
    const properties = propertiesOf(wire)
    expect(properties.maxLength).toMatchObject({ type: 'string' })
    expect(properties.maxLength?.maxLength).toBeUndefined()
  })
})
