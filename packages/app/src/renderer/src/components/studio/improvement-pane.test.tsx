// @vitest-environment happy-dom
import type { Document, DocumentVersion, ProfileSettings } from '@sema/shared'
import { act, cleanup, fireEvent, render as renderDom, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { updateShadowSession } from '../../lib/shadow-session'
import {
  ImprovementPane,
  ImprovementReasonStrip,
  ImprovementShadowWriting
} from './improvement-pane'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

afterEach(() => {
  cleanup()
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

const legacyOutOfOrderVersion: DocumentVersion = {
  ...version,
  text: 'First draft sentence has an issue. Second draft sentence has another.',
  improvement: {
    ...version.improvement!,
    text: 'First improved sentence fixes the issue clearly. Second improved sentence fixes another point clearly.',
    notesL1: [
      '第二条：把「Second improved sentence fixes another point clearly.」改得更简洁。',
      '第一条：把「First improved sentence fixes the issue clearly.」改得更清楚。'
    ]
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

function renderDomPane(
  overrides: {
    document?: Document
    version?: DocumentVersion
    blocked?: boolean
    onImproveAgain?: () => void
  } = {}
): HTMLElement {
  const { container } = renderDom(
    <ImprovementPane
      document={overrides.document ?? document}
      version={overrides.version ?? version}
      profile={profile}
      blocked={overrides.blocked}
      onAnnounce={() => undefined}
      onImproveAgain={overrides.onImproveAgain ?? (() => undefined)}
    />
  )
  return container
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

  it('treats a blank line as a paragraph break, not an empty paragraph', () => {
    const multiParagraphVersion: DocumentVersion = {
      ...version,
      text: 'First line.\nSecond line.',
      improvement: {
        ...version.improvement!,
        text: 'First line.\n\nSecond line.'
      }
    }
    const html = render({ version: multiParagraphVersion })

    expect(html).not.toContain('<p><br></p>')
    expect(html.match(/<p><span>First line\.<\/span><\/p>/g)).toHaveLength(2)
    expect(html.match(/<p><span>Second line\.<\/span><\/p>/g)).toHaveLength(2)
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

  it('displays legacy teaching notes in essay order, not stored order', () => {
    const html = render({ version: legacyOutOfOrderVersion })
    expect(html).toContain('2 条')
    const text = html.replace(/<[^>]*>/g, '')
    expect(text.indexOf('第一条')).toBeGreaterThan(-1)
    expect(text.indexOf('第二条')).toBeGreaterThan(-1)
    expect(text.indexOf('第一条')).toBeLessThan(text.indexOf('第二条'))
  })

  it('copies teaching notes in that same essay order', () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })
    Object.defineProperty(window, 'sema', {
      value: {
        improvement: {
          onShadowJudgeChanged: () => () => undefined
        }
      },
      configurable: true
    })
    renderDom(
      <ImprovementPane
        document={document}
        version={legacyOutOfOrderVersion}
        profile={profile}
        onAnnounce={() => undefined}
      />
    )

    act(() => {
      fireEvent.click(screen.getByText('复制教学提示'))
    })

    expect(writeText).toHaveBeenCalledWith(
      '• 第一条：把「First improved sentence fixes the issue clearly.」改得更清楚。\n• 第二条：把「Second improved sentence fixes another point clearly.」改得更简洁。'
    )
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
      <ImprovementReasonStrip onConfirm={() => undefined} onCancel={() => undefined} />
    )
    expect(html).toContain('再改提示（可选）')
    expect(html).toContain('比如：更正式一些，或再短一点')
    expect(html).toContain('按这个提示重新生成')
    expect(html).toContain('取消')
    expect(html).toContain('maxLength="200"')
    expect(html).toContain('dir="auto"')
    expect(html).toContain('0 / 200')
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
    expect(html).not.toContain('data-shadow-entry')
  })

  it('offers 自己写一遍 for a complete exemplar, even when a re-run is blocked', () => {
    const html = render()
    expect(html).toMatch(/<button[^>]*data-shadow-entry=""[^>]*>自己写一遍<\/button>/)

    const blockedHtml = render({ blocked: true })
    const entry = blockedHtml.match(
      /<button[^>]*data-shadow-entry=""[^>]*>自己写一遍<\/button>/
    )?.[0]
    expect(entry).toBeDefined()
    expect(entry).not.toMatch(/\sdisabled(?:="")?[\s>]/)
  })

  it('writes with the original and exemplar hidden, and the notes open', () => {
    updateShadowSession('v-shadow-writing', {
      stage: 'writing',
      attempt: 'Last weekend I visited a small cafe.'
    })
    const container = renderDomPane({ version: { ...version, id: 'v-shadow-writing' } })
    const html = container.innerHTML
    const text = container.textContent ?? ''

    expect(html).toContain('data-shadow-writing=""')
    expect(text).toContain('我的版本')
    expect(text).toContain('Last weekend I visited a small cafe.')
    expect(text).toContain('写的时候想看就看，不算作弊。')
    expect(text).toContain('这里写的不会改动你的原稿。')
    expect(text).toContain('过去时保持一致。')
    expect(text).toContain('写完了')
    expect(text).toContain('退出')
    expect(text).toContain('看一眼示范')
    expect(text).not.toContain('你的原文')
    expect(text).not.toContain('Last weekend I go to a coffee shop.')
    expect(text).not.toContain('Last weekend I went to a cozy coffee shop.')
    expect(html).not.toContain('improve-removed')
    expect(html).not.toContain('improve-inserted')
    const editor = container.querySelector('[data-shadow-attempt]')
    // The visible label names the editor; there is no second aria-label copy.
    const labelId = editor?.getAttribute('aria-labelledby')
    expect(labelId).toBeTruthy()
    const label = [...container.querySelectorAll('p')].find((entry) => entry.id === labelId)
    expect(label?.textContent).toBe('我的版本')
    expect(screen.getByRole('textbox', { name: '我的版本' })).toBe(editor)
    expect(editor?.getAttribute('aria-multiline')).toBe('true')
  })

  it('pins the exemplar as a second column while writing continues', () => {
    updateShadowSession('v-shadow-peek', {
      stage: 'writing',
      peekPinned: true,
      attempt: 'Last weekend I visited a small cafe.'
    })
    const container = renderDomPane({ version: { ...version, id: 'v-shadow-peek' } })
    const html = container.innerHTML
    const text = container.textContent ?? ''

    expect(html).toContain('data-shadow-writing=""')
    expect(text).toContain('收起示范')
    expect(text).toContain('目标水平示范')
    expect(text).toContain('Last weekend I went to a cozy coffee shop.')
    expect(text).toContain('Last weekend I visited a small cafe.')
  })

  it('renders a restored multi-paragraph attempt as separate prose paragraphs', () => {
    updateShadowSession('v-shadow-paragraphs', {
      stage: 'writing',
      attempt: 'First paragraph.\n\nSecond paragraph.'
    })
    const container = renderDomPane({ version: { ...version, id: 'v-shadow-paragraphs' } })
    const wrapper = container.querySelector('[data-shadow-writing] .prose-doc.doc-editor')
    const paragraphs = [...(wrapper?.querySelectorAll('.tiptap p') ?? [])].map(
      (paragraph) => paragraph.textContent
    )

    expect(wrapper).not.toBeNull()
    // The blank line is a paragraph break, never an empty paragraph.
    expect(paragraphs).toEqual(['First paragraph.', 'Second paragraph.'])
  })

  it('serializes edited paragraphs back to newline-separated attempt text', async () => {
    const onAttemptChange = vi.fn()
    const { container } = renderDom(
      <ImprovementShadowWriting
        title="A Late Latte"
        exemplar="Last weekend I went to a cozy coffee shop."
        goal="CEFR B1"
        profile={profile}
        attempt="First paragraph."
        peekPinned={false}
        onAttemptChange={onAttemptChange}
      />
    )
    const editor = container.querySelector<HTMLElement>('[data-shadow-attempt]')
    expect(editor).not.toBeNull()

    act(() => {
      const enter = new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        bubbles: true,
        cancelable: true
      })
      Object.defineProperty(enter, 'keyCode', { value: 13 })
      editor!.dispatchEvent(enter)
    })
    await vi.waitFor(() => {
      expect(container.querySelectorAll('.tiptap p')).toHaveLength(2)
    })
    const second = container.querySelectorAll<HTMLElement>('.tiptap p')[1]!
    act(() => {
      second.textContent = 'X'
      editor!.dispatchEvent(new Event('input', { bubbles: true }))
    })

    await vi.waitFor(() => {
      expect(onAttemptChange).toHaveBeenLastCalledWith('First paragraph.\nX')
    })
    expect([...container.querySelectorAll('.tiptap p')].map((p) => p.textContent)).toEqual([
      'First paragraph.',
      'X'
    ])
  })

  it('focuses the caret at the end of a restored multi-paragraph attempt', async () => {
    const { container } = renderDom(
      <ImprovementShadowWriting
        title="A Late Latte"
        exemplar="Last weekend I went to a cozy coffee shop."
        goal="CEFR B1"
        profile={profile}
        attempt={'First paragraph.\nSecond paragraph.'}
        peekPinned={false}
        onAttemptChange={() => undefined}
      />
    )
    const editor = container.querySelector<HTMLElement>('[data-shadow-attempt]')

    expect(editor).not.toBeNull()
    // TipTap applies the mount focus on a later tick; happy-dom does not
    // surface it through document.activeElement, so assert the focused
    // editor surface and the DOM caret at the end of the last paragraph.
    await vi.waitFor(() => {
      expect(editor!.className).toContain('ProseMirror-focused')
      const selection = window.getSelection()
      expect(selection?.anchorNode?.textContent).toContain('Second paragraph.')
      expect(selection?.anchorOffset).toBe('Second paragraph.'.length)
    })
  })

  it('syncs an externally changed attempt prop into the editor', () => {
    const onAttemptChange = vi.fn()
    const writing = (attempt: string) => (
      <ImprovementShadowWriting
        title="A Late Latte"
        exemplar="Last weekend I went to a cozy coffee shop."
        goal="CEFR B1"
        profile={profile}
        attempt={attempt}
        peekPinned={false}
        onAttemptChange={onAttemptChange}
      />
    )
    const { container, rerender } = renderDom(writing('First paragraph.'))
    const paragraphs = (): (string | null)[] =>
      [...container.querySelectorAll('.tiptap p')].map((paragraph) => paragraph.textContent)

    expect(paragraphs()).toEqual(['First paragraph.'])

    rerender(writing('Replacement.\nSecond line.'))
    expect(paragraphs()).toEqual(['Replacement.', 'Second line.'])

    // Echoing the synced value back leaves the editor content untouched.
    rerender(writing('Replacement.\nSecond line.'))
    expect(paragraphs()).toEqual(['Replacement.', 'Second line.'])
  })

  it('pins blank-line separated exemplar paragraphs without an extra empty paragraph', () => {
    updateShadowSession('v-shadow-peek-paragraphs', {
      stage: 'writing',
      peekPinned: true,
      attempt: 'Last weekend I visited a small cafe.'
    })
    const container = renderDomPane({
      version: {
        ...version,
        id: 'v-shadow-peek-paragraphs',
        improvement: {
          ...version.improvement!,
          text: 'First paragraph.\n\nSecond paragraph.'
        }
      }
    })
    const html = container.innerHTML

    expect(html).not.toContain('<p><br></p>')
    expect(html).toContain('<p>First paragraph.</p>')
    expect(html).toContain('<p>Second paragraph.</p>')
  })

  it('compares the attempt and the exemplar with change marks', () => {
    updateShadowSession('v-shadow-compare', {
      stage: 'compare',
      attempt: 'Last weekend I go to a cafe.'
    })
    const html = render({ version: { ...version, id: 'v-shadow-compare' } })
    const text = html.replace(/<[^>]*>/g, '')

    expect(html).toContain('data-shadow-compare=""')
    expect(text).not.toContain('你的原文')
    expect(text).toContain('我的版本')
    expect(text).toContain('目标水平示范')
    expect(text).toContain('让模型点评我的版本')
    expect(text).toContain('退出')
    expect(html).toContain('<span class="improve-removed">go</span>')
    expect(html).toContain('<span class="improve-inserted">went</span>')
    expect(html).toContain('<span class="improve-inserted">cozy coffee shop</span>')
  })

  it('shows the judgement as a verdict chip and one L1 note above the teaching notes', () => {
    updateShadowSession('v-shadow-judged', {
      stage: 'compare',
      attempt: 'Last weekend I visited a small cafe.',
      judgement: { verdict: 'closeToGoal', noteL1: '意思保住了，搭配还可以再稳一点。' }
    })
    const html = render({ version: { ...version, id: 'v-shadow-judged' } })
    const text = html.replace(/<[^>]*>/g, '')

    expect(html).toContain('data-shadow-judgement=""')
    expect(text).toContain('模型点评')
    expect(text).toContain('接近目标')
    expect(text).toContain('意思保住了，搭配还可以再稳一点。')
    expect(text.indexOf('意思保住了')).toBeLessThan(text.indexOf('过去时保持一致。'))
    expect(text).not.toContain('应用')
    expect(text).not.toContain('接受')
  })

  it('disables the judgement button for an empty attempt', () => {
    updateShadowSession('v-shadow-empty', { stage: 'compare', attempt: '' })
    const html = render({ version: { ...version, id: 'v-shadow-empty' } })

    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>让模型点评我的版本<\/button>/)
  })
})
