import { describe, expect, it } from 'vitest'
import {
  PROVIDER_PRESETS,
  findPresetByBaseUrl,
  presetById,
  presetRequiredHeaders,
  presetUrlKey
} from './presets'

describe('provider presets', () => {
  it('lists the curated catalog, majors first and Custom last', () => {
    const ids = PROVIDER_PRESETS.map((preset) => preset.id)
    expect(ids).toEqual([
      'openai',
      'anthropic',
      'google',
      'deepseek',
      'glm',
      'qwen',
      'kimi',
      'mistral',
      'xai',
      'cohere',
      'openrouter',
      'opencode-go',
      'opencode',
      'siliconflow',
      'groq',
      'fireworks',
      'deepinfra',
      'together',
      'cerebras',
      'nvidia',
      'novita',
      'minimax',
      'sambanova',
      'huggingface',
      'upstage',
      'ollama',
      'lmstudio',
      'llama-cpp',
      'vllm',
      'custom'
    ])
  })

  it('carries only the settled fields — never model catalogs', () => {
    for (const preset of PROVIDER_PRESETS) {
      expect(preset.name.length).toBeGreaterThan(0)
      const keys = Object.keys(preset)
        .filter((key) => key !== 'requestHeaders')
        .sort()
      expect(keys).toEqual(['baseUrl', 'docsUrl', 'id', 'kind', 'name'].sort())
      expect(preset).not.toHaveProperty('models')
      expect(preset).not.toHaveProperty('modelIds')
    }
  })

  it('marks cloud, local and custom rows for the connection form', () => {
    expect(presetById('deepseek')?.kind).toBe('cloud')
    expect(presetById('opencode-go')?.kind).toBe('cloud')
    expect(presetById('ollama')?.kind).toBe('local')
    expect(presetById('llama-cpp')?.kind).toBe('local')
    expect(presetById('custom')?.kind).toBe('custom')

    // Only Custom may be empty; every other row is a real service root and
    // never ends in a slash (the adapter appends `/chat/completions`).
    for (const preset of PROVIDER_PRESETS.filter((row) => row.kind !== 'custom')) {
      expect(preset.baseUrl).toMatch(/^https?:\/\//)
      expect(preset.baseUrl.endsWith('/')).toBe(false)
    }
  })

  it('keeps ids and base URLs unique', () => {
    expect(new Set(PROVIDER_PRESETS.map((preset) => preset.id)).size).toBe(PROVIDER_PRESETS.length)
    const urls = PROVIDER_PRESETS.filter((preset) => preset.baseUrl !== '').map((preset) =>
      presetUrlKey(preset.baseUrl)
    )
    expect(new Set(urls).size).toBe(urls.length)
  })

  it('derives the preset from a base URL and falls back to custom', () => {
    expect(presetById('deepseek')?.name).toBe('DeepSeek')
    expect(findPresetByBaseUrl('https://api.deepseek.com/v1/')?.id).toBe('deepseek')
    expect(findPresetByBaseUrl('https://opencode.ai/inference/go/openai/v1/')?.id).toBe(
      'opencode-go'
    )
    expect(findPresetByBaseUrl('https://example.com/v1')).toBeNull()
  })
})

describe('preset request headers', () => {
  const goUrl = 'https://opencode.ai/inference/go/openai/v1'

  it('declares the session header only for OpenCode Go', () => {
    expect(presetById('opencode-go')?.requestHeaders).toEqual([
      { name: 'x-opencode-session', value: { kind: 'run-session' } }
    ])
    expect(presetById('openai')?.requestHeaders).toBeUndefined()
    expect(presetById('opencode')?.requestHeaders).toBeUndefined()
    expect(presetById('custom')?.requestHeaders).toBeUndefined()
  })

  it('materializes a run-session rule from the run id', () => {
    expect(presetRequiredHeaders(goUrl, { runSessionId: 'run-123' })).toEqual({
      'x-opencode-session': 'run-123'
    })
  })

  it('adds nothing without a run id or outside a preset with rules', () => {
    expect(presetRequiredHeaders(goUrl, {})).toEqual({})
    expect(presetRequiredHeaders(goUrl, { runSessionId: '' })).toEqual({})
    expect(
      presetRequiredHeaders('https://api.deepseek.com/v1', { runSessionId: 'run-123' })
    ).toEqual({})
  })

  it('keeps the header a user already set, matching names case-insensitively', () => {
    expect(
      presetRequiredHeaders(goUrl, { runSessionId: 'run-123' }, { 'X-OpenCode-Session': 'mine' })
    ).toEqual({})
    expect(
      presetRequiredHeaders(goUrl, { runSessionId: 'run-123' }, { 'X-Tenant': 'sema' })
    ).toEqual({ 'x-opencode-session': 'run-123' })
  })

  it('matches a Custom connection pointed at the same URL', () => {
    expect(presetRequiredHeaders(`${goUrl}/`, { runSessionId: 'run-123' })).toEqual({
      'x-opencode-session': 'run-123'
    })
  })
})
