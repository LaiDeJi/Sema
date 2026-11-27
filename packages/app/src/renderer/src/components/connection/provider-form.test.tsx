import type { ConnectionView } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { ProviderForm } from './provider-form'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const noop = (): void => {}

const saved: ConnectionView = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  resolvedBaseUrl: 'https://api.deepseek.com/v1',
  modelId: 'deepseek-chat',
  verifiedAt: '2026-11-21T08:00:00.000Z',
  verified: true,
  requiresKey: true,
  hasKey: true
}

function render(connection: ConnectionView | null): string {
  return renderToStaticMarkup(<ProviderForm connection={connection} onSaved={noop} />)
}

function renderSettings(connection: ConnectionView): string {
  return renderToStaticMarkup(
    <ProviderForm connection={connection} advanced mode="settings" onSaved={noop} />
  )
}

describe('ProviderForm base URL visibility (#33)', () => {
  it('hides the base URL for a cloud preset', () => {
    const html = render(saved)

    expect(html).not.toContain('Base URL')
    expect(html).not.toContain('https://api.deepseek.com/v1')
  })

  it('hides the resolved endpoint for a cloud preset', () => {
    const html = render({ ...saved, resolvedBaseUrl: 'https://api.deepseek.com' })

    expect(html).not.toContain('实际端点')
    expect(html).not.toContain('api.deepseek.com')
  })

  it('recognizes a typed service root without /v1', () => {
    const html = render({ ...saved, baseUrl: 'https://api.deepseek.com' })

    expect(html).not.toContain('Base URL')
    expect(html).not.toContain('https://api.deepseek.com')
  })

  it('shows the base URL for a local endpoint', () => {
    const html = render({ ...saved, name: 'Ollama', baseUrl: 'http://localhost:11434/v1' })

    expect(html).toContain('Base URL')
    expect(html).toContain('http://localhost:11434/v1')
  })

  it('shows the base URL for a URL that is no preset (custom)', () => {
    const html = render({ ...saved, name: 'Mirror', baseUrl: 'https://example.com/v1' })

    expect(html).toContain('Base URL')
    expect(html).toContain('https://example.com/v1')
  })

  it('hydrates the model picker from the saved catalog', () => {
    const html = render({
      ...saved,
      modelCatalog: { models: ['deepseek-chat', 'deepseek-reasoner'] }
    })

    expect(html).toContain('2 个模型 · 已保存')
    expect(html).not.toContain('name="connection-model-id"')
    expect(html).toContain('deepseek-chat')
  })

  it('falls back to the manual model field without a saved catalog', () => {
    const html = render(saved)

    expect(html).toContain('name="connection-model-id"')
  })
})

describe('ProviderForm app-wide effort picker', () => {
  it('sits beside the model field in Settings, defaulting to the provider', () => {
    const html = renderSettings(saved)

    expect(html).toContain('推理强度')
    expect(html).toContain('服务商默认')
    expect(html).toContain('name="connection-model-id"')
  })

  it('stays out of onboarding', () => {
    expect(render(saved)).not.toContain('推理强度')
  })

  it('shows the saved provider-defined effort verbatim when it is not translated', () => {
    const html = renderSettings({
      ...saved,
      modelId: 'custom-model',
      providerOptions: { reasoningEffort: 'turbo' }
    })

    expect(html).toContain('turbo')
  })

  it('hides the picker for a known non-reasoning model', () => {
    expect(renderSettings({ ...saved, modelId: 'gpt-4o' })).not.toContain('推理强度')
  })

  it('shows a known reasoning model’s declared labels', () => {
    const html = renderSettings({
      ...saved,
      modelId: 'gpt-5',
      providerOptions: { reasoningEffort: 'minimal' }
    })

    expect(html).toContain('推理强度')
    expect(html).toContain('最低')
  })
})
