import type { Document, DocumentVersion, ProfileSettings } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { ImprovementPane, ImprovementReasonStrip } from './improvement-pane'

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
  working: { type: 'doc' },
  versions: []
}

const version: DocumentVersion = {
  id: 'v1',
  documentId: 'd1',
  reviewedAt: '2026-11-21T08:10:00.000Z',
  mode: 'improvement',
  text: 'Last weekend I go to a coffee shop.',
  issues: [],
  wordCount: 8,
  model: 'deepseek-chat',
  elapsedMs: 900,
  improvement: {
    text: 'Last weekend I went to a cozy coffee shop.',
    notesL1: ['过去时保持一致。', '地点表达更自然。', '句子结构清楚。'],
    goalLevel: { framework: 'cefr', level: 'B1' }
  }
}

function render(
  overrides: {
    document?: Document
    version?: DocumentVersion
    blocked?: boolean
    onImproveAgain?: () => void
  } = {}
): string {
  return renderToStaticMarkup(
    <ImprovementPane
      document={overrides.document ?? document}
      version={overrides.version ?? version}
      profile={profile}
      blocked={overrides.blocked}
      onAnnounce={() => undefined}
      onImproveAgain={overrides.onImproveAgain ?? (() => undefined)}
    />
  )
}

describe('goal-level improvement pane', () => {
  it('shows the original and the exemplar side by side with the goal level', () => {
    const html = render()
    const text = html.replace(/<[^>]*>/g, '')
    expect(html).toContain('你的原文')
    expect(html).toContain('目标水平示范')
    expect(html).toContain('CEFR B1')
    expect(text).toContain('Last weekend I go to a coffee shop.')
    expect(text).toContain('Last weekend I went to a cozy coffee shop.')
  })

  it('marks improved wording in green and replaced wording in grey, never as an error', () => {
    const html = render()
    expect(html).toContain('<span class="improve-removed">go</span>')
    expect(html).toContain('<span class="improve-inserted">went</span>')
    expect(html).toContain('<span class="improve-inserted">cozy</span>')
    expect(html).toContain(
      '绿色标记表示润色后的措辞，灰色删除线表示被替换的措辞。两者都不代表错误。'
    )
    expect(html).not.toContain('灰色标记只表示文字变化')
    expect(html).not.toContain('review-mark')
    expect(html).not.toContain('--feedback')
  })

  it('renders a continuous multiword change as one marked span on each side', () => {
    const insertedVersion: DocumentVersion = {
      ...version,
      text: 'I like tea.',
      improvement: {
        ...version.improvement!,
        text: 'I really enjoy tea.'
      }
    }
    const insertedHtml = renderToStaticMarkup(
      <ImprovementPane
        document={{ ...document, meta: { ...document.meta, targetWords: 4 } }}
        version={insertedVersion}
        profile={profile}
        onAnnounce={() => undefined}
      />
    )

    expect(insertedHtml).toContain('<span class="improve-inserted">really enjoy</span>')
    expect(insertedHtml).not.toContain('<span class="improve-inserted">really</span>')
    expect(insertedHtml).not.toContain('<span class="improve-inserted">enjoy</span>')
    expect(insertedHtml.replace(/<[^>]*>/g, '')).toContain('I really enjoy tea.')

    const deletedVersion: DocumentVersion = {
      ...version,
      text: 'I really enjoy tea.',
      improvement: {
        ...version.improvement!,
        text: 'I like tea.'
      }
    }
    const deletedHtml = renderToStaticMarkup(
      <ImprovementPane
        document={{ ...document, meta: { ...document.meta, targetWords: 4 } }}
        version={deletedVersion}
        profile={profile}
        onAnnounce={() => undefined}
      />
    )

    expect(deletedHtml).toContain('<span class="improve-removed">really enjoy</span>')
    expect(deletedHtml).not.toContain('<span class="improve-removed">really</span>')
    expect(deletedHtml).not.toContain('<span class="improve-removed">enjoy</span>')
    expect(deletedHtml.replace(/<[^>]*>/g, '')).toContain('I really enjoy tea.')
  })

  it('offers Copy and a collapsible teaching-notes strip', () => {
    const html = render()
    expect(html).toContain('复制示范文本')
    expect(html).toContain('教学提示')
    expect(html).toContain('3 条')
    expect(html).toContain('过去时保持一致。')
    expect(html).toContain('aria-expanded="true"')
    expect(html).not.toContain('接受')
    expect(html).not.toContain('应用')
    expect(html).not.toContain('错题本')
  })

  it('shows the withheld-notes notice from the version field in both locales', async () => {
    const withheldVersion: DocumentVersion = {
      ...version,
      improvement: {
        ...version.improvement!,
        notesWithheld: 2
      }
    }

    const zh = render({ version: withheldVersion }).replace(/<[^>]*>/g, '')
    expect(zh).toContain('有 2 条教学提示引用了原文中不存在的话，已隐藏。')

    await i18n.changeLanguage('en')
    try {
      const en = render({ version: withheldVersion }).replace(/<[^>]*>/g, '')
      expect(en).toContain('Withheld 2 teaching notes that quoted text that does not exist.')
    } finally {
      await i18n.changeLanguage('zh-CN')
    }
  })

  it('offers Improve to goal level again beside Copy for a complete improvement', () => {
    const html = render()
    expect(html).toContain('重新生成示范')
    expect(html).toMatch(/<button[^>]*data-primary-action[^>]*>重新生成示范<\/button>/)
    expect(html).not.toContain('示范不完整')
    expect(html).not.toContain('再改提示（可选）')
  })

  it('shows the stored re-run reason as one quiet line under the header', async () => {
    const withReason: DocumentVersion = {
      ...version,
      improvement: { ...version.improvement!, reason: '更正式一些' }
    }

    const zh = render({ version: withReason }).replace(/<[^>]*>/g, '')
    expect(zh).toContain('再改原因：“更正式一些”')

    await i18n.changeLanguage('en')
    try {
      const en = render({ version: withReason }).replace(/<[^>]*>/g, '')
      expect(en).toContain('Re-run reason: “更正式一些”')
    } finally {
      await i18n.changeLanguage('zh-CN')
    }
  })

  it('offers an optional one-line reason strip with any-language input', () => {
    const html = renderToStaticMarkup(
      <ImprovementReasonStrip open onConfirm={() => undefined} onCancel={() => undefined} />
    )
    expect(html).toContain('再改提示（可选）')
    expect(html).toContain('比如：更正式一些，或再短一点')
    expect(html).toContain('按这个提示重新生成')
    expect(html).toContain('取消')
    expect(html).toContain('maxLength="200"')
    expect(html).toContain('dir="auto"')

    const closed = renderToStaticMarkup(
      <ImprovementReasonStrip open={false} onConfirm={() => undefined} onCancel={() => undefined} />
    )
    expect(closed).toBe('')
  })

  it('disables Improve to goal level again below the practice minimum', () => {
    const html = render({ blocked: true })
    expect(html).toMatch(
      /<button[^>]*data-primary-action[^>]*disabled=""[^>]*>重新生成示范<\/button>/
    )
  })

  it('labels an existing short improvement incomplete and disables copying', () => {
    const source = Array.from({ length: 280 }, (_, index) => `word${index}`).join(' ')
    const shortVersion: DocumentVersion = {
      ...version,
      text: source,
      improvement: {
        ...version.improvement!,
        text: Array.from({ length: 38 }, (_, index) => `short${index}`).join(' ')
      }
    }
    const html = renderToStaticMarkup(
      <ImprovementPane
        document={{ ...document, meta: { ...document.meta, targetWords: 200 } }}
        version={shortVersion}
        profile={profile}
        onAnnounce={() => undefined}
        onRegenerate={() => undefined}
      />
    )

    expect(html).toContain('示范不完整')
    expect(html).toContain('历史记录')
    expect(html).toContain('重新生成示范')
    expect(html).toContain('复制示范文本')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>复制示范文本<\/button>/)
    expect(html).toContain('过去时保持一致。')
  })
})
