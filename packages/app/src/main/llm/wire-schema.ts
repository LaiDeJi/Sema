import { z } from 'zod'

type JsonObject = Record<string, unknown>

/** Keywords whose value is a map of child schemas, not data. */
const SCHEMA_MAP_KEYWORDS = new Set([
  'properties',
  'patternProperties',
  'dependentSchemas',
  'definitions',
  '$defs'
])

/** Keywords whose value is one child schema or a list of them. */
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
 * Converts a Zod output schema to the JSON Schema sent to the provider.
 *
 * Wire schemas never carry string `maxLength` (ADR 0006): one first-class
 * endpoint enforces it as a generation cap, hard-cutting the answer mid-word
 * while still reporting `stop`. The caps stay app-side, where every caller
 * parses the terminal object again. The strict-object closure mirrors the
 * adapter's Zod path (`additionalProperties: false`) so the request shape is
 * otherwise the same.
 *
 * Wire schemas are also strict-complete (ADR 0010): some strict providers
 * reject any object whose `required` omits a key in `properties`, so every
 * property is listed, in declaration order. Optional semantics stay app-side
 * by making the shared schemas' optional fields nullable; a field with a Zod
 * default (e.g. resolved ids) must simply be returned.
 */
export function wireSchemaOf(schema: z.ZodType): JsonObject {
  return walk(
    z.toJSONSchema(schema, { target: 'draft-7', io: 'input', reused: 'inline' })
  ) as JsonObject
}

function walkMap(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
  const result: JsonObject = {}
  for (const [key, child] of Object.entries(value as JsonObject)) {
    result[key] = walk(child)
  }
  return result
}

function walkValue(value: unknown): unknown {
  return Array.isArray(value) ? value.map(walk) : walk(value)
}

function walk(node: unknown): unknown {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return node
  const record = node as JsonObject
  const type = record['type']
  const asString = type === 'string' || (Array.isArray(type) && type.includes('string'))
  const asObject = type === 'object' || (Array.isArray(type) && type.includes('object'))

  const result: JsonObject = {}
  for (const [key, value] of Object.entries(record)) {
    if (asString && key === 'maxLength') continue
    // Only schema-bearing positions are rewritten. A `default`, `examples`,
    // `const`, or `enum` may contain JSON data that merely looks like a
    // schema (`{ "type": "object" }`); it is data and must survive verbatim.
    if (SCHEMA_MAP_KEYWORDS.has(key)) result[key] = walkMap(value)
    else if (SCHEMA_KEYWORDS.has(key)) result[key] = walkValue(value)
    else result[key] = value
  }
  if (asObject) {
    const additional = result['additionalProperties']
    // Same rule as the adapter: absent or boolean closures become false; a
    // schema-valued closure was already walked above and is kept.
    if (additional === null || additional === undefined || typeof additional === 'boolean') {
      result['additionalProperties'] = false
    }
  }
  // Strict-complete: list every declared property (ADR 0010). `walk` only
  // visits schema positions, so a data value that merely looks like an
  // object schema (`default`, `examples`) never reaches this branch.
  const properties = result['properties']
  if (properties !== null && typeof properties === 'object' && !Array.isArray(properties)) {
    result['required'] = Object.keys(properties)
  }
  return result
}
