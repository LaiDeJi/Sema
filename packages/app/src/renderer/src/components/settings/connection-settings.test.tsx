// @vitest-environment happy-dom
import type { ConnectionView } from '@sema/shared'
import { act, cleanup, render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { ConnectionSettingsSection } from './connection-settings'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { sema?: unknown }).sema
})

const noop = (): void => {}

const connection: ConnectionView = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com',
  resolvedBaseUrl: 'https://api.deepseek.com/v1',
  modelId: 'deepseek-chat',
  verifiedAt: '2026-11-21T08:00:00.000Z',
  headers: { 'X-Tenant': 'sema' },
  verified: true,
  requiresKey: true,
  hasKey: true
}

function renderStatic(view: ConnectionView | null): string {
  return renderToStaticMarkup(
    <ConnectionSettingsSection
      connection={view}
      visible={false}
      focus={null}
      request={0}
      onConnectionChanged={noop}
      onDirtyChange={noop}
      onFocusConsumed={noop}
    />
  )
}

describe('Settings 模型与连接 summary', () => {
  it('shows the dot, name, states, model, and actions without a cloud endpoint', () => {
    const html = renderStatic(connection)

    expect(html).toContain('所有档案共用这个连接。')
    expect(html).toContain('DeepSeek')
    expect(html).toContain('已验证')
    expect(html).toContain('密钥已保存')
    expect(html).toContain('deepseek-chat')
    expect(html).not.toContain('https://api.deepseek.com/v1')
    expect(html).not.toContain('输入 https://api.deepseek.com')
    expect(html).toContain('更换')
    expect(html).toContain('测试连接')
    expect(html).toContain('高级选项')
    expect(html).toContain('已设置')
  })

  it('keeps the effective endpoint visible for a custom connection', () => {
    const html = renderStatic({
      ...connection,
      name: 'Mirror',
      baseUrl: 'https://example.com',
      resolvedBaseUrl: 'https://example.com/v1'
    })

    expect(html).toContain('https://example.com/v1')
    expect(html).toContain('输入 https://example.com')
  })

  it('uses 重试 and the short note when unverified', () => {
    const html = renderStatic({ ...connection, verifiedAt: null, verified: false })

    expect(html).toContain('未验证')
    expect(html).toContain('重试')
    expect(html).toContain('连接已保存，但还没验证通过；批改可能失败。')
    expect(html).not.toContain('可以稍后在设置里重试。')
  })

  it('opens 密钥缺失 at the key field and never claims a key is saved', () => {
    const html = renderStatic({ ...connection, hasKey: false })

    expect(html).toContain('密钥缺失')
    expect(html).not.toContain('密钥已保存')
    expect(html).toContain('保存后，下一次批改生效；正在进行的批改不受影响。')
  })
})

// Partial SemaApi stub: the section and catalog wrapper only read connection.ensureCatalog.
function stubEnsureCatalog(impl: () => Promise<unknown>) {
  const ensureCatalog = vi.fn(impl)
  Object.defineProperty(window, 'sema', {
    configurable: true,
    value: { connection: { ensureCatalog } }
  })
  return ensureCatalog
}

function section(view: ConnectionView | null, visible: boolean) {
  return (
    <ConnectionSettingsSection
      connection={view}
      visible={visible}
      focus={null}
      request={0}
      onConnectionChanged={noop}
      onDirtyChange={noop}
      onFocusConsumed={noop}
    />
  )
}

async function flushEffects(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('ConnectionSettingsSection auto-fetch on open', () => {
  it('fetches forced models when the tab becomes visible, once per entry', async () => {
    const ensureCatalog = stubEnsureCatalog(() =>
      Promise.resolve({
        connection,
        probe: { kind: 'ok', models: ['deepseek-chat'], resolvedBaseUrl: null }
      })
    )
    const { rerender } = render(section(connection, false))
    await flushEffects()
    expect(ensureCatalog).not.toHaveBeenCalled()

    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).toHaveBeenCalledTimes(1)
    expect(ensureCatalog).toHaveBeenCalledWith({ force: true })

    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).toHaveBeenCalledTimes(1)

    rerender(section(connection, false))
    await flushEffects()
    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).toHaveBeenCalledTimes(2)
  })

  it('fetches when Settings lands directly on the connection tab', async () => {
    const ensureCatalog = stubEnsureCatalog(() => Promise.resolve(null))

    render(section(connection, true))
    await flushEffects()

    expect(ensureCatalog).toHaveBeenCalledTimes(1)
    expect(ensureCatalog).toHaveBeenCalledWith({ force: true })
  })

  it('does not fetch without a saved connection', async () => {
    const ensureCatalog = stubEnsureCatalog(() => Promise.resolve(null))

    render(section(null, true))
    await flushEffects()

    expect(ensureCatalog).not.toHaveBeenCalled()
  })

  it('does not fetch a remote connection without its key', async () => {
    const ensureCatalog = stubEnsureCatalog(() => Promise.resolve(null))

    render(section({ ...connection, hasKey: false }, true))
    await flushEffects()

    expect(ensureCatalog).not.toHaveBeenCalled()
  })

  it('fetches a local connection without a key', async () => {
    const ensureCatalog = stubEnsureCatalog(() => Promise.resolve(null))
    const local: ConnectionView = {
      ...connection,
      name: 'Ollama',
      baseUrl: 'http://localhost:11434/v1',
      requiresKey: false,
      hasKey: false
    }

    render(section(local, true))
    await flushEffects()

    expect(ensureCatalog).toHaveBeenCalledTimes(1)
  })

  it('shares one probe across overlapping visible entries', async () => {
    let resolveProbe: (value: unknown) => void = () => {}
    const ensureCatalog = stubEnsureCatalog(
      () =>
        new Promise<unknown>((resolve) => {
          resolveProbe = resolve
        })
    )
    const { rerender } = render(section(connection, false))
    await flushEffects()

    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).toHaveBeenCalledTimes(1)

    rerender(section(connection, false))
    await flushEffects()
    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveProbe(null)
      await Promise.resolve()
    })
  })

  it('consumes the entry when no connection exists yet, so a mid-entry save does not fetch', async () => {
    const ensureCatalog = stubEnsureCatalog(() => Promise.resolve(null))
    const { rerender } = render(section(null, true))
    await flushEffects()
    expect(ensureCatalog).not.toHaveBeenCalled()

    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).not.toHaveBeenCalled()

    rerender(section(connection, false))
    await flushEffects()
    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).toHaveBeenCalledTimes(1)
  })

  it('consumes the entry when the remote key is missing, so saving it mid-entry does not fetch', async () => {
    const ensureCatalog = stubEnsureCatalog(() => Promise.resolve(null))
    const { rerender } = render(section({ ...connection, hasKey: false }, true))
    await flushEffects()
    expect(ensureCatalog).not.toHaveBeenCalled()

    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).not.toHaveBeenCalled()

    rerender(section(connection, false))
    await flushEffects()
    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).toHaveBeenCalledTimes(1)
  })

  it('swallows a failed fetch silently and retries on the next entry', async () => {
    const ensureCatalog = stubEnsureCatalog(() => Promise.reject(new Error('unreachable')))
    const { rerender, queryByRole } = render(section(connection, true))
    await flushEffects()

    expect(ensureCatalog).toHaveBeenCalledTimes(1)
    expect(queryByRole('alert')).toBeNull()

    rerender(section(connection, false))
    await flushEffects()
    rerender(section(connection, true))
    await flushEffects()
    expect(ensureCatalog).toHaveBeenCalledTimes(2)
    expect(queryByRole('alert')).toBeNull()
  })
})
