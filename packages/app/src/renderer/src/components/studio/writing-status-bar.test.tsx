import type { ConnectionView, Document } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { WritingStatusBar } from './writing-status-bar'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const document: Document = {
  schemaVersion: 1,
  id: 'd1',
  meta: {
    title: 'A Late Latte',
    kind: 'free',
    targetWords: 20,
    unit: 'word',
    createdAt: '2026-11-21T07:00:00.000Z',
    updatedAt: '2026-11-21T08:00:00.000Z'
  },
  working: { type: 'doc', content: [{ type: 'paragraph' }] },
  versions: []
}

const connection: ConnectionView = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  resolvedBaseUrl: null,
  modelId: 'deepseek-chat',
  verifiedAt: null,
  verified: false,
  requiresKey: true,
  hasKey: true
}

function render(value: ConnectionView | null): string {
  return renderToStaticMarkup(
    <WritingStatusBar
      document={document}
      wordCount={3}
      connection={value}
      targetLanguage="en"
      disabled={false}
      onChange={() => Promise.resolve()}
    />
  )
}

describe('writing model picker hydration', () => {
  it('takes the saved catalog without probing', () => {
    const html = render({
      ...connection,
      modelCatalog: { models: ['deepseek-chat', 'deepseek-reasoner'] }
    })

    expect(html).toContain('2 个可选模型')
    expect(html).toContain('deepseek-chat')
  })

  it('shows no saved-list hint without a catalog', () => {
    expect(render(connection)).not.toContain('个可选模型')
  })
})
