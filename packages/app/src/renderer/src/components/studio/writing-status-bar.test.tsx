import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { WritingStatusBar } from './writing-status-bar'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

function render(kind: 'free' | 'practice'): string {
  return renderToStaticMarkup(
    <WritingStatusBar wordCount={3} targetWords={20} unit="word" targetLanguage="en" kind={kind} />
  )
}

describe('writing footer', () => {
  it('shows a plain count for free writing', () => {
    const html = render('free')

    expect(html).toMatch(/3\s*词/)
    expect(html).not.toContain('/ 20')
  })

  it('shows progress against the minimum for practice documents', () => {
    expect(render('practice')).toMatch(/3\s*\/\s*20\s*词/)
  })

  it('carries no model, effort, or manual model-id control', () => {
    for (const html of [render('free'), render('practice')]) {
      expect(html).not.toContain('写作模型')
      expect(html).not.toContain('推理强度')
      expect(html).not.toContain('name="writing-model-id"')
      expect(html).not.toContain('role="listbox"')
    }
  })
})
