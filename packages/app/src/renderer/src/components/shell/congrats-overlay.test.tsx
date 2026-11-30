import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { CongratsOverlay } from './congrats-overlay'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

describe('clean-check congratulations overlay', () => {
  it('is a fixed click-through card with the settled clean-check copy', () => {
    const html = renderToStaticMarkup(<CongratsOverlay onDone={() => undefined} />)
    expect(html).toContain('data-congrats-overlay')
    expect(html).toContain('pointer-events-none')
    expect(html).toContain('fixed')
    expect(html).toContain('没有发现问题')
    expect(html).toContain('这篇检查通过，继续写下去。')
  })

  it('draws ink and grey confetti, never the improvement green or issue red', () => {
    const html = renderToStaticMarkup(<CongratsOverlay onDone={() => undefined} />)
    expect(html.match(/class="congrats-particle"/g)).toHaveLength(12)
    expect(html.match(/data-tone="grey"/g)).toHaveLength(6)
    expect(html).not.toContain('improve-inserted')
    expect(html).not.toContain('feedback')
  })
})
