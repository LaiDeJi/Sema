// @vitest-environment happy-dom
import type { ConnectionView } from '@sema/shared'
import { cleanup, fireEvent, render as renderDom, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { ProviderForm } from './provider-form'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { sema?: unknown }).sema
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

  it('shows the snapshot `none` effort for a provider-declared model', () => {
    const html = renderSettings({
      ...saved,
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      resolvedBaseUrl: 'https://api.openai.com/v1',
      modelId: 'gpt-5.1',
      providerOptions: { reasoningEffort: 'none' }
    })

    expect(html).toContain('推理强度')
    expect(html).toContain('无')
  })

  it('hides the picker for a toggle-only reasoning model', () => {
    const html = renderSettings({
      ...saved,
      name: 'Anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      resolvedBaseUrl: 'https://api.anthropic.com/v1',
      modelId: 'claude-haiku-4-5'
    })

    expect(html).not.toContain('推理强度')
  })

  it('hides the picker for an explicitly empty endpoint effort list', () => {
    const html = renderSettings({
      ...saved,
      modelId: 'custom-model',
      modelCatalog: {
        models: ['custom-model'],
        efforts: { 'custom-model': [] }
      }
    })

    expect(html).not.toContain('推理强度')
  })

  it('prefers endpoint-reported efforts from the saved catalog', () => {
    const html = renderSettings({
      ...saved,
      modelId: 'custom-model',
      modelCatalog: {
        models: ['custom-model'],
        efforts: { 'custom-model': ['none', 'turbo'] }
      },
      providerOptions: { reasoningEffort: 'turbo' }
    })

    expect(html).toContain('推理强度')
    expect(html).toContain('turbo')
  })
})

describe('ProviderForm model switch effort normalization', () => {
  function stubCatalog(): void {
    ;(window as unknown as { sema: unknown }).sema = {
      connection: { ensureCatalog: vi.fn(() => Promise.resolve(null)) }
    }
  }

  function renderInteractive(connection: ConnectionView) {
    stubCatalog()
    return renderDom(
      <ProviderForm connection={connection} advanced mode="settings" onSaved={noop} />
    )
  }

  it('clears an effort the new model does not declare', () => {
    const view = renderInteractive({
      ...saved,
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      resolvedBaseUrl: 'https://api.openai.com/v1',
      modelId: 'custom-model',
      providerOptions: { reasoningEffort: 'xhigh' }
    })
    const input = view.container.querySelector<HTMLInputElement>(
      'input[name="connection-model-id"]'
    )
    expect(input).not.toBeNull()
    expect(view.container.textContent).toContain('推理强度')

    fireEvent.change(input!, { target: { value: 'gpt-5.1' } })

    // gpt-5.1 declares none/low/medium/high under OpenAI; xhigh is dropped
    // back to the provider default.
    expect(view.container.textContent).toContain('服务商默认')
    expect(view.container.textContent).not.toContain('极高')
  })

  it('hides the picker when switching to a known non-reasoning model', () => {
    const view = renderInteractive({
      ...saved,
      modelId: 'deepseek-chat',
      providerOptions: { reasoningEffort: 'high' }
    })
    const input = view.container.querySelector<HTMLInputElement>(
      'input[name="connection-model-id"]'
    )
    expect(input).not.toBeNull()
    expect(view.container.textContent).toContain('推理强度')

    fireEvent.change(input!, { target: { value: 'gpt-4o' } })

    expect(view.container.textContent).not.toContain('推理强度')
  })

  it('keeps a declared effort when switching models', () => {
    const view = renderInteractive({
      ...saved,
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      resolvedBaseUrl: 'https://api.openai.com/v1',
      modelId: 'custom-model',
      providerOptions: { reasoningEffort: 'low' }
    })
    const input = view.container.querySelector<HTMLInputElement>(
      'input[name="connection-model-id"]'
    )
    expect(input).not.toBeNull()

    fireEvent.change(input!, { target: { value: 'gpt-5.1' } })

    expect(view.container.textContent).toContain('推理强度')
    expect(view.container.textContent).toContain('低')
  })
})

describe('ProviderForm saved endpoint efforts across edits', () => {
  function stubSema(connection: Record<string, unknown>): void {
    ;(window as unknown as { sema: unknown }).sema = {
      connection: {
        ensureCatalog: vi.fn(() => Promise.resolve(null)),
        ...connection
      }
    }
  }

  function buttonWithText(container: HTMLElement, text: string): HTMLButtonElement {
    const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
      candidate.textContent?.includes(text)
    )
    expect(button).toBeDefined()
    return button!
  }

  function effortOptionLabels(): string[] {
    return [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((option) =>
      (option.textContent ?? '').replace('✓', '').trim()
    )
  }

  it('keeps offering endpoint efforts after a switch clears the saved effort', () => {
    stubSema({})
    const view = renderDom(
      <ProviderForm
        connection={{
          ...saved,
          modelId: 'custom-model',
          providerOptions: { reasoningEffort: 'xhigh' },
          modelCatalog: {
            models: ['custom-model', 'endpoint-model'],
            efforts: { 'custom-model': ['xhigh'], 'endpoint-model': ['low'] }
          }
        }}
        advanced
        mode="settings"
        onSaved={noop}
      />
    )

    fireEvent.click(buttonWithText(view.container, '手动填写模型 ID'))
    const input = view.container.querySelector<HTMLInputElement>(
      'input[name="connection-model-id"]'
    )
    expect(input).not.toBeNull()
    fireEvent.change(input!, { target: { value: 'endpoint-model' } })

    // The switch cleared `xhigh` (endpoint-model declares only `low`); the
    // picker must still judge by the saved endpoint map, not the fallback.
    fireEvent.click(buttonWithText(view.container, '服务商默认'))
    expect(effortOptionLabels()).toEqual(['服务商默认', '低'])
  })

  it('restores saved endpoint efforts after a failed probe', async () => {
    const probe = vi.fn(() => Promise.resolve({ kind: 'unreachable' }))
    stubSema({ probe })
    const view = renderDom(
      <ProviderForm
        connection={{
          ...saved,
          modelId: 'custom-model',
          providerOptions: { reasoningEffort: 'turbo' },
          modelCatalog: {
            models: ['custom-model'],
            efforts: { 'custom-model': ['turbo'] }
          }
        }}
        advanced
        mode="settings"
        onSaved={noop}
      />
    )

    fireEvent.click(buttonWithText(view.container, '获取模型列表'))
    await waitFor(() => expect(probe).toHaveBeenCalled())

    // A failed probe writes nothing in main; the saved map still applies, so
    // the picker offers `turbo` only — not the generic fallback list.
    fireEvent.click(buttonWithText(view.container, 'turbo'))
    expect(effortOptionLabels()).toEqual(['服务商默认', 'turbo'])
  })

  it('sends a save-triggered probe models together with its efforts', async () => {
    const probe = vi.fn(() =>
      Promise.resolve({
        kind: 'ok',
        models: ['probe-model'],
        resolvedBaseUrl: null,
        efforts: { 'probe-model': ['low'] }
      })
    )
    const save = vi.fn((draft: { modelId: string }) =>
      Promise.resolve({ ...saved, modelId: draft.modelId })
    )
    stubSema({ probe, save })
    const view = renderDom(
      <ProviderForm
        connection={{ ...saved, modelId: '' }}
        advanced
        mode="settings"
        onSaved={noop}
      />
    )
    const form = view.container.querySelector('form')
    expect(form).not.toBeNull()

    fireEvent.submit(form!)

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: 'probe-model',
        models: ['probe-model'],
        modelEfforts: { 'probe-model': ['low'] }
      })
    )
  })
})
