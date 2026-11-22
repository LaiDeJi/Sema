import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { DrillJudgeFailureActions } from './drill-session'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const noop = (): void => {}

describe('drill judging failure actions', () => {
  it('offers retry, check connection, and skip after a failed judge', () => {
    const html = renderToStaticMarkup(
      <DrillJudgeFailureActions
        failure={{ kind: 'auth', httpStatus: 401 }}
        onRetry={noop}
        onSkip={noop}
        onCheckConnection={noop}
      />
    )

    expect(html).toContain('重试')
    expect(html).toContain('检查连接')
    expect(html).toContain('跳过这题')
  })

  it('keeps the model-not-found failure actionable through the same actions', () => {
    const html = renderToStaticMarkup(
      <DrillJudgeFailureActions
        failure={{ kind: 'model', httpStatus: 404 }}
        onRetry={noop}
        onSkip={noop}
        onCheckConnection={noop}
      />
    )

    expect(html).toContain('检查连接')
  })
})
