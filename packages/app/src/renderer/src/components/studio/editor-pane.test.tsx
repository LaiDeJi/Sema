// @vitest-environment happy-dom
import type { Document, ProfileSettings } from '@sema/shared'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { EditorPane } from './editor-pane'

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
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: [{ kind: 'preset', id: 'daily' }]
}

const document: Document = {
  schemaVersion: 1,
  id: 'd1',
  meta: {
    title: 'A Late Latte',
    kind: 'free',
    targetWords: 100,
    unit: 'word',
    createdAt: '2026-11-21T08:00:00.000Z',
    updatedAt: '2026-11-21T08:00:00.000Z'
  },
  working: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Last weekend I went to a coffee shop.' }]
      }
    ]
  },
  versions: []
}

async function flushReactEffects(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('editor pane', () => {
  it('does not autosave on mount or when the read-only flag toggles', async () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <EditorPane document={document} profile={profile} onChange={onChange} />
    )
    await flushReactEffects()
    expect(onChange).not.toHaveBeenCalled()

    rerender(<EditorPane document={document} profile={profile} readOnly onChange={onChange} />)
    await flushReactEffects()
    expect(onChange).not.toHaveBeenCalled()

    rerender(<EditorPane document={document} profile={profile} onChange={onChange} />)
    await flushReactEffects()
    expect(onChange).not.toHaveBeenCalled()
  })
})
