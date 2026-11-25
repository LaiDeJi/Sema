import type { ConnectionView } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { ConnectionSettingsSection } from './connection-settings'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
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

function render(view: ConnectionView | null): string {
  return renderToStaticMarkup(
    <ConnectionSettingsSection
      connection={view}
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
    const html = render(connection)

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
    const html = render({
      ...connection,
      name: 'Mirror',
      baseUrl: 'https://example.com',
      resolvedBaseUrl: 'https://example.com/v1'
    })

    expect(html).toContain('https://example.com/v1')
    expect(html).toContain('输入 https://example.com')
  })

  it('uses 重试 and the short note when unverified', () => {
    const html = render({ ...connection, verifiedAt: null, verified: false })

    expect(html).toContain('未验证')
    expect(html).toContain('重试')
    expect(html).toContain('连接已保存，但还没验证通过；批改可能失败。')
    expect(html).not.toContain('可以稍后在设置里重试。')
  })

  it('opens 密钥缺失 at the key field and never claims a key is saved', () => {
    const html = render({ ...connection, hasKey: false })

    expect(html).toContain('密钥缺失')
    expect(html).not.toContain('密钥已保存')
    expect(html).toContain('保存后，下一次批改生效；正在进行的批改不受影响。')
  })
})
