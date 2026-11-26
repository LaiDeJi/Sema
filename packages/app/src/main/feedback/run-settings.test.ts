import { describe, expect, it } from 'vitest'
import { resolveFeedbackRunConfiguration } from './run-settings'

const connection = {
  modelId: 'deepseek-chat',
  providerOptions: { temperature: 0.2 }
}

describe('feedback run configuration', () => {
  it('uses the app-level defaults when the writing has no overrides', () => {
    expect(resolveFeedbackRunConfiguration({}, connection)).toEqual({
      modelId: 'deepseek-chat',
      providerOptions: { temperature: 0.2 }
    })
  })

  it('uses the writing model without changing the saved connection', () => {
    expect(resolveFeedbackRunConfiguration({ modelId: 'qwen3-max' }, connection)).toEqual({
      modelId: 'qwen3-max',
      providerOptions: { temperature: 0.2 }
    })
  })

  it('merges the writing effort over the connection provider options', () => {
    expect(resolveFeedbackRunConfiguration({ effort: 'high' }, connection)).toEqual({
      modelId: 'deepseek-chat',
      effort: 'high',
      providerOptions: { temperature: 0.2, reasoningEffort: 'high' }
    })
  })

  it('sends only effort when the connection has no provider options', () => {
    expect(
      resolveFeedbackRunConfiguration(
        { modelId: 'writer-model', effort: 'low' },
        { modelId: 'default-model' }
      )
    ).toEqual({
      modelId: 'writer-model',
      effort: 'low',
      providerOptions: { reasoningEffort: 'low' }
    })
  })
})
