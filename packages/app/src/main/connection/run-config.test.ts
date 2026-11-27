import { describe, expect, it } from 'vitest'
import { connectionRunConfiguration } from './run-config'

describe('connection run configuration', () => {
  it('uses the app-wide model and persisted effort', () => {
    expect(
      connectionRunConfiguration({
        modelId: 'deepseek-chat',
        providerOptions: { temperature: 0.2, reasoningEffort: 'high' }
      })
    ).toEqual({
      modelId: 'deepseek-chat',
      effort: 'high',
      providerOptions: { temperature: 0.2, reasoningEffort: 'high' }
    })
  })

  it('leaves effort absent for the provider default', () => {
    expect(connectionRunConfiguration({ modelId: 'mock-model' })).toEqual({
      modelId: 'mock-model'
    })
    expect(
      connectionRunConfiguration({ modelId: 'mock-model', providerOptions: { temperature: 0.2 } })
    ).toEqual({ modelId: 'mock-model', providerOptions: { temperature: 0.2 } })
  })

  it('carries provider-defined effort ids verbatim', () => {
    expect(
      connectionRunConfiguration({
        modelId: 'custom-model',
        providerOptions: { reasoningEffort: 'xhigh' }
      }).effort
    ).toBe('xhigh')
  })
})
