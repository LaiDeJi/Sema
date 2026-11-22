import { describe, expect, it } from 'vitest'
import { PROVIDER_PRESETS, findPresetByBaseUrl, presetById } from './presets'

describe('provider presets', () => {
  it('lists the settled v1 providers plus custom, each with name, base URL and docs link', () => {
    const ids = PROVIDER_PRESETS.map((preset) => preset.id)
    expect(ids).toEqual([
      'deepseek',
      'glm',
      'qwen',
      'kimi',
      'openai',
      'openrouter',
      'siliconflow',
      'groq',
      'fireworks',
      'deepinfra',
      'together',
      'mistral',
      'xai',
      'cerebras',
      'nvidia',
      'novita',
      'upstage',
      'ollama',
      'lmstudio',
      'custom'
    ])

    for (const preset of PROVIDER_PRESETS) {
      expect(preset.name.length).toBeGreaterThan(0)
      expect(preset).not.toHaveProperty('models')
      expect(preset).not.toHaveProperty('modelIds')
    }
  })

  it('carries only the four settled fields', () => {
    for (const preset of PROVIDER_PRESETS) {
      expect(Object.keys(preset).sort()).toEqual(['baseUrl', 'docsUrl', 'id', 'name'])
    }
  })

  it('derives the preset from a base URL and falls back to custom', () => {
    expect(presetById('deepseek')?.name).toBe('DeepSeek')
    expect(findPresetByBaseUrl('https://api.deepseek.com/v1/')?.id).toBe('deepseek')
    expect(findPresetByBaseUrl('https://example.com/v1')).toBeNull()
  })
})
