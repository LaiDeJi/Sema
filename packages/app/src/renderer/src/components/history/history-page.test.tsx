import type { DocumentSummary, ProfileSettings } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { HistoryList } from './history-page'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

const profile: ProfileSettings = {
  schemaVersion: 1,
  id: 'p1',
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-CN',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: []
}

function summary(
  overrides: Partial<Omit<DocumentSummary, 'meta'>> & {
    meta?: Partial<DocumentSummary['meta']>
  } = {}
): DocumentSummary {
  const base: DocumentSummary = {
    id: 'd1',
    meta: {
      title: 'A Late Latte',
      kind: 'free',
      targetWords: 120,
      unit: 'word',
      createdAt: '2026-11-20T04:00:00.000Z',
      updatedAt: '2026-11-24T04:00:00.000Z'
    },
    wordCount: 88,
    hasVersions: false
  }
  return { ...base, ...overrides, meta: { ...base.meta, ...(overrides.meta ?? {}) } }
}

function render(overrides: Partial<Parameters<typeof HistoryList>[0]> = {}): string {
  return renderToStaticMarkup(
    <HistoryList
      profile={profile}
      documents={[summary()]}
      error={false}
      onOpen={() => {}}
      onStartWriting={() => {}}
      onRetry={() => {}}
      {...overrides}
    />
  )
}

describe('writing history list', () => {
  it('renders one row per document with its kind, words, and date', () => {
    const html = render({
      documents: [
        summary(),
        summary({
          id: 'd2',
          meta: { title: '练习一', kind: 'practice' }
        })
      ]
    })
    expect(html).toContain('A Late Latte')
    expect(html).toContain('练习一')
    expect(html).toContain('自由写作')
    expect(html).toContain('练习')
    expect(html).toContain('88')
    expect(html).toContain('词')
    expect(html).toContain('2026')
  })

  it('shows the empty state with its exit into writing', () => {
    const html = render({ documents: [] })
    expect(html).toContain('还没有写过文章')
    expect(html).toContain('开始写作')
  })

  it('hides an untouched blank draft but keeps a reviewed blank document', () => {
    const html = render({
      documents: [
        summary({ id: 'blank', wordCount: 0, meta: { title: 'Blank draft' } }),
        summary({
          id: 'reviewed',
          wordCount: 0,
          hasVersions: true,
          meta: { title: 'Reviewed draft' }
        })
      ]
    })

    expect(html).not.toContain('Blank draft')
    expect(html).toContain('Reviewed draft')
  })

  it('shows the empty state when every document is an untouched blank draft', () => {
    const html = render({
      documents: [summary({ id: 'blank', wordCount: 0, meta: { title: 'Blank draft' } })]
    })

    expect(html).not.toContain('Blank draft')
    expect(html).toContain('还没有写过文章')
  })

  it('offers a retry instead of an empty list when the read fails', () => {
    const html = render({ documents: null, error: true })
    expect(html).toContain('读取写作记录时出错')
    expect(html).toContain('重试')
    expect(html).not.toContain('还没有写过文章')
  })

  it('stays on the loading line until the read answers', () => {
    const html = render({ documents: null })
    expect(html).toContain('正在读取写作记录')
    expect(html).not.toContain('还没有写过文章')
  })
})
