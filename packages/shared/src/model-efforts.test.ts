import { describe, expect, it } from 'vitest'
import {
  effortFitsModel,
  effortIdsForModel,
  effortLabelKey,
  endpointEffortsFromEntries,
  isKnownEffortId,
  modelEffortCapability,
  modelsDevProviderIdsForBaseUrl,
  reasoningEffortOf,
  resolveModelEffortCapability,
  sanitizeEndpointEfforts,
  MODEL_EFFORT_SNAPSHOT_META,
  ReasoningEffortSchema
} from './model-efforts'
import { MODEL_EFFORT_PROVIDERS, MODEL_EFFORT_SETS } from './model-effort-snapshot'

describe('model effort capabilities', () => {
  it('offers declared effort ids for a known reasoning model', () => {
    // Bare `o3` is unambiguous across the snapshot and keeps its declared set.
    expect(effortIdsForModel('o3')).toEqual(['low', 'medium', 'high'])
    expect(modelEffortCapability('o3')).toEqual({
      reasoning: true,
      efforts: ['low', 'medium', 'high']
    })
    // A gateway id resolves exactly under its derived provider.
    expect(effortIdsForModel('openai/gpt-5', { providerId: 'openrouter' })).toEqual([
      'minimal',
      'low',
      'medium',
      'high'
    ])
  })

  it('hides the picker for a known non-reasoning model', () => {
    expect(effortIdsForModel('gpt-4o')).toEqual([])
    expect(effortFitsModel('high', 'gpt-4o')).toBe(false)
    expect(effortIdsForModel('gpt-4o', { baseUrl: 'https://api.openai.com/v1' })).toEqual([])
  })

  it('falls back to low/medium/high for an unknown or custom model', () => {
    expect(effortIdsForModel('mock-model')).toEqual(['low', 'medium', 'high'])
    expect(effortIdsForModel('my/private-finetune')).toEqual(['low', 'medium', 'high'])
    expect(modelEffortCapability('mock-model')).toBeNull()
    expect(resolveModelEffortCapability('mock-model').source).toBe('fallback')
  })

  it('resets an effort the newly selected model does not declare', () => {
    // `gpt-5` bare is ambiguous in the snapshot, so it stays on the fallback
    // and cannot judge an id; with the OpenAI provider context its declared
    // successor `gpt-5.1` judges exactly.
    expect(effortFitsModel('xhigh', 'gpt-5')).toBe(true)
    expect(effortFitsModel('xhigh', 'gpt-5.1', { providerId: 'openai' })).toBe(false)
    expect(effortFitsModel('low', 'gpt-5.1', { providerId: 'openai' })).toBe(true)
    // Unknown models cannot be judged: keep a provider-defined id verbatim.
    expect(effortFitsModel('max', 'custom-endpoint-model')).toBe(true)
  })

  it('translates known effort labels and shows unknown ids verbatim', () => {
    expect(isKnownEffortId('minimal')).toBe(true)
    expect(isKnownEffortId('none')).toBe(true)
    expect(effortLabelKey('xhigh')).toBe('connection.effort.xhigh')
    expect(effortLabelKey('none')).toBe('connection.effort.none')
    expect(effortLabelKey('turbo')).toBeNull()
  })

  it('accepts any provider-defined effort id', () => {
    for (const id of ['minimal', 'low', 'xhigh', 'max', 'turbo']) {
      expect(ReasoningEffortSchema.parse(id)).toBe(id)
    }
    expect(ReasoningEffortSchema.safeParse('').success).toBe(false)
  })

  it('includes the declared `none` effort where the snapshot declares it', () => {
    expect(effortIdsForModel('gpt-5.1', { baseUrl: 'https://api.openai.com/v1' })).toEqual([
      'none',
      'low',
      'medium',
      'high'
    ])
    expect(effortFitsModel('none', 'gpt-5.1', { baseUrl: 'https://api.openai.com/v1' })).toBe(true)
  })

  it('hides the picker for toggle/budget-only reasoning models', () => {
    const context = { baseUrl: 'https://api.anthropic.com/v1' }
    const resolved = resolveModelEffortCapability('claude-haiku-4-5', context)
    expect(resolved).toEqual({ reasoning: true, efforts: [], source: 'provider' })
    expect(effortIdsForModel('claude-haiku-4-5', context)).toEqual([])
    expect(effortFitsModel('high', 'claude-haiku-4-5', context)).toBe(false)
  })
})

describe('model effort resolution precedence', () => {
  it('prefers endpoint-reported efforts over every snapshot tier', () => {
    const context = {
      baseUrl: 'https://api.openai.com/v1',
      endpointEfforts: { 'gpt-5.1': ['high', 'max'] }
    }
    expect(resolveModelEffortCapability('gpt-5.1', context)).toEqual({
      reasoning: true,
      efforts: ['high', 'max'],
      source: 'endpoint'
    })
    expect(effortFitsModel('low', 'gpt-5.1', context)).toBe(false)
    expect(effortFitsModel('max', 'gpt-5.1', context)).toBe(true)
  })

  it('resolves an unknown model from endpoint efforts alone', () => {
    const context = { endpointEfforts: { 'my-model': ['turbo'] } }
    expect(effortIdsForModel('my-model', context)).toEqual(['turbo'])
    expect(effortFitsModel('low', 'my-model', context)).toBe(false)
  })

  it('treats an explicit empty endpoint list as declared no-options', () => {
    const context = { endpointEfforts: { 'my-model': [] } }
    expect(effortIdsForModel('my-model', context)).toEqual([])
    expect(resolveModelEffortCapability('my-model', context).source).toBe('endpoint')
  })

  it('ignores an endpoint list holding only the `default` sentinel', () => {
    const context = { endpointEfforts: { 'gpt-5': ['default'] } }
    expect(resolveModelEffortCapability('gpt-5', context).source).toBe('fallback')
  })

  it('matches endpoint efforts only by the exact model id', () => {
    const context = {
      baseUrl: 'https://api.openai.com/v1',
      endpointEfforts: { 'GPT-5.1': ['max'] }
    }
    const resolved = resolveModelEffortCapability('gpt-5.1', context)
    expect(resolved.source).toBe('provider')
    expect(resolved.efforts).toEqual(['none', 'low', 'medium', 'high'])
  })

  it('never strips a foreign prefix down to the derived provider entry', () => {
    // `foo/gpt-4o` is not an OpenAI id; the provider tier must not claim it by
    // suffix even though the bare id resolves unambiguously afterwards.
    expect(resolveModelEffortCapability('foo/gpt-4o', { providerId: 'openai' })).toEqual({
      reasoning: false,
      efforts: [],
      source: 'bare'
    })
    expect(resolveModelEffortCapability('foo/gpt-5.1', { providerId: 'openai' }).source).not.toBe(
      'provider'
    )
  })

  it('matches a provider-scoped entry by base URL and by provider id', () => {
    expect(
      resolveModelEffortCapability('gpt-5.1', { baseUrl: 'https://api.openai.com/v1' })
    ).toEqual({
      reasoning: true,
      efforts: ['none', 'low', 'medium', 'high'],
      source: 'provider'
    })
    // The provider/model form under its own provider strips to the bare key.
    expect(resolveModelEffortCapability('openai/gpt-5.1', { providerId: 'openai' }).source).toBe(
      'provider'
    )
    // A Sema preset id expands to its models.dev provider.
    expect(effortIdsForModel('glm-5.3', { providerId: 'glm' })).toEqual(['low', 'high', 'max'])
  })

  it('resolves an unambiguous canonical id without provider context', () => {
    // Every snapshot entry canonicalizing to openai/gpt-4o is non-reasoning.
    expect(resolveModelEffortCapability('openai/gpt-4o')).toEqual({
      reasoning: false,
      efforts: [],
      source: 'canonical'
    })
  })

  it('resolves an unambiguous bare id without provider context', () => {
    expect(resolveModelEffortCapability('o3')).toEqual({
      reasoning: true,
      efforts: ['low', 'medium', 'high'],
      source: 'bare'
    })
    expect(resolveModelEffortCapability('gpt-4o')).toEqual({
      reasoning: false,
      efforts: [],
      source: 'bare'
    })
  })

  it('falls back rather than guessing when snapshot entries conflict', () => {
    // Bare and canonical `gpt-5` entries disagree across providers.
    expect(resolveModelEffortCapability('gpt-5')).toEqual({
      reasoning: true,
      efforts: ['low', 'medium', 'high'],
      source: 'fallback'
    })
    expect(modelEffortCapability('gpt-5')).toBeNull()
  })

  it('derives provider identity from preset-owned base URLs only', () => {
    expect(modelsDevProviderIdsForBaseUrl('https://api.openai.com/v1')).toEqual(['openai'])
    expect(modelsDevProviderIdsForBaseUrl('https://openrouter.ai/api/v1')).toEqual(['openrouter'])
    expect(modelsDevProviderIdsForBaseUrl('https://open.bigmodel.cn/api/paas/v4')).toEqual([
      'zhipuai'
    ])
    expect(modelsDevProviderIdsForBaseUrl('https://api.z.ai/api/paas/v4')).toEqual(['zai'])
    expect(modelsDevProviderIdsForBaseUrl('https://example.com/v1')).toEqual([])
    expect(modelsDevProviderIdsForBaseUrl(null)).toEqual([])
    // Local presets serve whatever the user loaded; they derive no provider.
    expect(modelsDevProviderIdsForBaseUrl('http://localhost:11434/v1')).toEqual([])
    expect(modelsDevProviderIdsForBaseUrl('http://127.0.0.1:1234/v1')).toEqual([])
    expect(modelsDevProviderIdsForBaseUrl('http://localhost:8080/v1')).toEqual([])
    // Naming a local preset directly must not borrow its raw id either (the
    // snapshot carries an `lmstudio` provider whose entries must stay unused).
    expect(
      resolveModelEffortCapability('qwen/qwen3-30b-a3b-2507', { providerId: 'lmstudio' }).source
    ).not.toBe('provider')
  })
})

describe('app-wide effort from provider options', () => {
  it('reads a configured effort', () => {
    expect(reasoningEffortOf({ temperature: 0.2, reasoningEffort: 'high' })).toBe('high')
  })

  it('reports no effort for the provider default or a non-string value', () => {
    expect(reasoningEffortOf(undefined)).toBeUndefined()
    expect(reasoningEffortOf({})).toBeUndefined()
    expect(reasoningEffortOf({ reasoningEffort: '' })).toBeUndefined()
    expect(reasoningEffortOf({ reasoningEffort: 3 })).toBeUndefined()
    // The `default` sentinel (any case, padded) is the provider default and
    // is never an offerable id, even hand-written into providerOptions.
    expect(reasoningEffortOf({ reasoningEffort: 'default' })).toBeUndefined()
    expect(reasoningEffortOf({ reasoningEffort: ' Default ' })).toBeUndefined()
    expect(reasoningEffortOf({ reasoningEffort: ' high ' })).toBe('high')
    expect(effortFitsModel('default', 'mock-model')).toBe(false)
    expect(effortFitsModel('Default', 'mock-model')).toBe(false)
  })
})

describe('endpoint-reported effort parsing', () => {
  it('reads OpenRouter-style reasoning.supported_efforts', () => {
    const efforts = endpointEffortsFromEntries([
      { id: 'openai/gpt-5', reasoning: { supported_efforts: ['low', 'medium', 'high'] } }
    ])
    expect(efforts).toEqual({ 'openai/gpt-5': ['low', 'medium', 'high'] })
  })

  it('reads generic supported_efforts and reasoning_options effort values', () => {
    expect(endpointEffortsFromEntries([{ id: 'a', supported_efforts: ['none', 'high'] }])).toEqual({
      a: ['none', 'high']
    })
    expect(
      endpointEffortsFromEntries([
        {
          id: 'b',
          reasoning_options: [{ type: 'toggle' }, { type: 'effort', values: ['low', 'max'] }]
        }
      ])
    ).toEqual({ b: ['low', 'max'] })
  })

  it('treats null, absent, and boolean-only reasoning as unknown', () => {
    const efforts = endpointEffortsFromEntries([
      { id: 'a', reasoning: { supported_efforts: null } },
      { id: 'b', reasoning: true },
      { id: 'c', reasoning: false },
      { id: 'd' }
    ])
    expect(efforts).toEqual({})
  })

  it('drops malformed lists and the default sentinel instead of guessing', () => {
    const efforts = endpointEffortsFromEntries([
      { id: 'a', reasoning: { supported_efforts: ['low', 3] } },
      { id: 'b', supported_efforts: ['default', 'low', 'low', ' '] }
    ])
    expect(efforts).toEqual({ b: ['low'] })
  })

  it('keeps an explicit empty list and lets the first entry for a model win', () => {
    const efforts = endpointEffortsFromEntries([
      { id: 'a', supported_efforts: [] },
      { id: 'a', supported_efforts: ['high'] },
      { name: 'b', efforts: ['max'] }
    ])
    expect(efforts).toEqual({ a: [], b: ['max'] })
  })

  it('drops an over-long effort id as unreported instead of persisting it', () => {
    // Regression: the writer sanitizer must enforce the same ≤64 bound its
    // load schema does, or one long id poisons the whole saved connection.
    const longId = 'x'.repeat(65)
    expect(endpointEffortsFromEntries([{ id: 'a', supported_efforts: ['low', longId] }])).toEqual(
      {}
    )
    expect(sanitizeEndpointEfforts({ a: [longId] })).toEqual({})
    expect(sanitizeEndpointEfforts({ a: ['x'.repeat(64)] })).toEqual({ a: ['x'.repeat(64)] })
  })

  it('keeps a default-only list unreported through probe, persist, and resolve', () => {
    // Regression: `['default']` must not flip into a declared empty entry
    // once persisted; direct and persisted contexts must agree (fallback).
    const reported = endpointEffortsFromEntries([{ id: 'm', supported_efforts: ['default'] }])
    expect(reported).toEqual({})
    expect(sanitizeEndpointEfforts({ m: ['default'] })).toEqual({})
    expect(sanitizeEndpointEfforts({ m: [' Default ', ' '] })).toEqual({})
    expect(resolveModelEffortCapability('m', { endpointEfforts: reported }).source).toBe('fallback')
    expect(sanitizeEndpointEfforts({ m: [] })).toEqual({ m: [] })
  })

  it('bounds effort lists and map size', () => {
    const many = Array.from({ length: 20 }, (_, i) => `e${i}`)
    expect(endpointEffortsFromEntries([{ id: 'a', supported_efforts: many }])).toEqual({})
    const entries = Array.from({ length: 1005 }, (_, i) => ({
      id: `m${i}`,
      supported_efforts: ['low']
    }))
    expect(Object.keys(endpointEffortsFromEntries(entries))).toHaveLength(1000)
  })
})

describe('endpoint effort map sanitization', () => {
  it('trims, deduplicates, and drops the default sentinel', () => {
    expect(sanitizeEndpointEfforts({ ' a ': [' low ', 'low', 'default', 'high'] })).toEqual({
      a: ['low', 'high']
    })
  })

  it('skips non-array values, non-string members, and over-long lists', () => {
    expect(
      sanitizeEndpointEfforts({
        a: 'low',
        b: ['low', 2],
        c: Array.from({ length: 17 }, (_, i) => `e${i}`)
      })
    ).toEqual({})
  })

  it('restricts entries to allowed models and rejects non-objects', () => {
    expect(sanitizeEndpointEfforts({ a: ['low'], b: ['high'] }, ['a'])).toEqual({ a: ['low'] })
    expect(sanitizeEndpointEfforts(['a'])).toEqual({})
    expect(sanitizeEndpointEfforts(null)).toEqual({})
  })
})

describe('bundled model effort snapshot', () => {
  it('carries provenance and an interned, valid effort-set table', () => {
    expect(MODEL_EFFORT_SNAPSHOT_META.source).toBe('https://models.dev/api.json')
    expect(MODEL_EFFORT_SNAPSHOT_META.license).toBe('MIT')
    expect(MODEL_EFFORT_SNAPSHOT_META.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(MODEL_EFFORT_SETS[0]).toEqual([])
    const serialized = MODEL_EFFORT_SETS.map((set) => JSON.stringify(set))
    expect(new Set(serialized).size).toBe(serialized.length)
    for (const set of MODEL_EFFORT_SETS) {
      expect(set).not.toContain('default')
      // Interned sets obey the same bounds the endpoint map does: trimmed,
      // non-blank, deduplicated, ≤64 chars per id.
      expect(new Set(set).size).toBe(set.length)
      for (const id of set) {
        expect(id).toBe(id.trim())
        expect(id).not.toBe('')
        expect(id.length).toBeLessThanOrEqual(64)
      }
    }
  })

  it('stores provider-scoped entries referencing valid sets', () => {
    let count = 0
    for (const entries of Object.values(MODEL_EFFORT_PROVIDERS)) {
      const seenModelIds = new Set<string>()
      for (const [modelId, effortSetIndex, reasoning] of entries) {
        count += 1
        expect(modelId).toBe(modelId.trim().toLowerCase())
        expect(modelId.length).toBeLessThanOrEqual(256)
        // No duplicate model ids within one provider: the indexer keeps all
        // of them and falls through on conflict, but the generator must not
        // produce them in the first place.
        expect(seenModelIds.has(modelId)).toBe(false)
        seenModelIds.add(modelId)
        const efforts = MODEL_EFFORT_SETS[effortSetIndex]
        expect(efforts).toBeDefined()
        expect([0, 1]).toContain(reasoning)
        // A non-reasoning entry declares no effort ids.
        if (reasoning === 0) expect(efforts).toEqual([])
      }
    }
    // The committed snapshot is the full models.dev catalog, filtered to the
    // fields Sema consumes; a refresh that collapses it fails here loudly.
    expect(count).toBeGreaterThan(5000)
    expect(Object.keys(MODEL_EFFORT_PROVIDERS).length).toBeGreaterThan(100)
  })
})
