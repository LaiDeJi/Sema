import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { WritingStatusBar, type WritingStatusBarProps } from './writing-status-bar'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const noop = (): void => undefined

function render(overrides: Partial<WritingStatusBarProps> = {}): string {
  return renderToStaticMarkup(
    <WritingStatusBar
      wordCount={3}
      targetWords={20}
      unit="word"
      targetLanguage="en"
      kind="free"
      onCheckErrors={noop}
      onImproveToGoalLevel={noop}
      {...overrides}
    />
  )
}

function buttonFor(html: string, label: string): string | null {
  for (const entry of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    if ((entry[2] ?? '').includes(label)) return entry[1] ?? ''
  }
  return null
}

describe('writing footer', () => {
  it('shows a plain count for free writing', () => {
    const html = render()

    expect(html).toMatch(/3\s*词/)
    expect(html).not.toContain('/ 20')
  })

  it('shows progress against the minimum for practice documents', () => {
    expect(render({ kind: 'practice' })).toMatch(/3\s*\/\s*20\s*词/)
  })

  it('carries no model, effort, or manual model-id control', () => {
    for (const html of [render(), render({ kind: 'practice' })]) {
      expect(html).not.toContain('写作模型')
      expect(html).not.toContain('推理强度')
      expect(html).not.toContain('name="writing-model-id"')
      expect(html).not.toContain('role="listbox"')
    }
  })

  it('keeps the writing footer identity and carries both workspace actions', () => {
    const html = render()
    expect(html).toContain('data-footer="writing"')
    expect(html).toContain('生成目标水平示范')
    expect(html).toContain('检查错误')
    expect(buttonFor(html, '检查错误')).toContain('data-primary-action')
    expect(buttonFor(html, '生成目标水平示范')).toContain('data-secondary-action')
  })

  it('disables both actions below the practice minimum and keeps the blocked line', () => {
    const html = render({
      kind: 'practice',
      blocked: { minimum: 20, current: 3, remaining: 17, met: false }
    })
    expect(html).toContain('先写满 20 个词再获取反馈。还差 17 个。')
    for (const label of ['检查错误', '生成目标水平示范']) {
      const tag = buttonFor(html, label)
      expect(tag).not.toBeNull()
      expect(tag).toContain('disabled=""')
    }
  })

  it('disables both actions while a run streams', () => {
    const html = render({ running: true })
    for (const label of ['检查错误', '生成目标水平示范']) {
      expect(buttonFor(html, label)).toContain('disabled=""')
    }
  })
})
