import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { ClearTopicsDialog } from './clear-topics-dialog'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

describe('clear topics dialog', () => {
  it('names the saved suggestions to lose and protects writing documents', () => {
    const html = renderToStaticMarkup(
      <ClearTopicsDialog onCancel={() => {}} onConfirm={() => {}} />
    )
    expect(html).toContain('清除已保存的选题？')
    expect(html).toContain('写作和练习文档不会被删除')
    expect(html).toContain('取消')
    expect(html).toContain('更改并清除')
  })
})
