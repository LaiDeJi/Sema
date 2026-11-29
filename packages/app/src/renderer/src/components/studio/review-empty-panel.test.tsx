import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { ReviewEmptyPanel, type ReviewEmptyPanelProps } from './review-empty-panel'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const noop = (): void => undefined

function renderPanel(overrides: Partial<ReviewEmptyPanelProps> = {}): string {
  return renderToStaticMarkup(
    <ReviewEmptyPanel
      mode="correctness"
      targetLanguage="en"
      unit="word"
      blocked={null}
      onStart={noop}
      {...overrides}
    />
  )
}

describe('empty review workspace', () => {
  it('explains the missing correctness report and offers the explicit check', () => {
    const html = renderPanel()
    expect(html).toContain('data-review-empty="correctness"')
    expect(html).toContain('还没有检查错误')
    expect(html).toContain('还没有保存的检查结果')
    expect(html).toContain('检查错误')
  })

  it('explains the missing goal-level model and offers generation', () => {
    const html = renderPanel({ mode: 'refinement' })
    expect(html).toContain('data-review-empty="refinement"')
    expect(html).toContain('还没有目标水平示范')
    expect(html).toContain('还没有保存的示范')
    expect(html).toContain('生成目标水平示范')
  })

  it('mirrors the practice gate instead of firing a call below the minimum', () => {
    const html = renderPanel({
      blocked: { minimum: 20, current: 8, remaining: 12, met: false }
    })
    expect(html).toContain('disabled=""')
    expect(html).toContain('先写满 20 个词再获取反馈。还差 12 个。')
  })
})
