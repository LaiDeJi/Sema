import { describe, expect, it } from 'vitest'
import {
  effortFitsModel,
  effortIdsForModel,
  effortLabelKey,
  isKnownEffortId,
  modelEffortCapability,
  reasoningEffortOf,
  ReasoningEffortSchema
} from './model-efforts'

describe('model effort capabilities', () => {
  it('offers declared effort ids for a known reasoning model', () => {
    expect(effortIdsForModel('gpt-5')).toEqual(['minimal', 'low', 'medium', 'high'])
    expect(modelEffortCapability('o3')).toEqual({
      reasoning: true,
      efforts: ['low', 'medium', 'high']
    })
  })

  it('hides the picker for a known non-reasoning model', () => {
    expect(effortIdsForModel('gpt-4o')).toEqual([])
    expect(effortFitsModel('high', 'gpt-4o')).toBe(false)
  })

  it('falls back to low/medium/high for an unknown or custom model', () => {
    expect(effortIdsForModel('mock-model')).toEqual(['low', 'medium', 'high'])
    expect(effortIdsForModel('my/private-finetune')).toEqual(['low', 'medium', 'high'])
    expect(modelEffortCapability('mock-model')).toBeNull()
  })

  it('resets an effort the newly selected model does not declare', () => {
    expect(effortFitsModel('xhigh', 'gpt-5')).toBe(false)
    expect(effortFitsModel('low', 'gpt-5')).toBe(true)
    // Unknown models cannot be judged: keep a provider-defined id verbatim.
    expect(effortFitsModel('max', 'custom-endpoint-model')).toBe(true)
  })

  it('translates known effort labels and shows unknown ids verbatim', () => {
    expect(isKnownEffortId('minimal')).toBe(true)
    expect(effortLabelKey('xhigh')).toBe('connection.effort.xhigh')
    expect(effortLabelKey('turbo')).toBeNull()
  })

  it('accepts any provider-defined effort id', () => {
    for (const id of ['minimal', 'low', 'xhigh', 'max', 'turbo']) {
      expect(ReasoningEffortSchema.parse(id)).toBe(id)
    }
    expect(ReasoningEffortSchema.safeParse('').success).toBe(false)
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
  })
})
