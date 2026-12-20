import type { LevelImpressionsRead, LevelSuggestion } from '@sema/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { LevelBand } from './level-band'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

function impression(index: number, level = 'B2'): LevelImpressionsRead['impressions'][number] {
  return {
    eventId: `e${index}`,
    at: new Date(2026, 10, 1 + index * 3).toISOString(),
    framework: 'cefr',
    level
  }
}

function read(overrides: Partial<LevelImpressionsRead> = {}): LevelImpressionsRead {
  return {
    framework: 'cefr',
    goalLevel: { framework: 'cefr', level: 'B1' },
    impressions: [],
    remaining: 6,
    suggestion: null,
    dismissal: null,
    dismissed: false,
    ...overrides
  }
}

const suggestion: LevelSuggestion = {
  framework: 'cefr',
  evidenceLevel: 'B2',
  suggestedLevel: 'B2',
  count: 5,
  spanDays: 24
}

function render(value: LevelImpressionsRead, props: Partial<Parameters<typeof LevelBand>[0]> = {}) {
  return renderToStaticMarkup(
    <LevelBand
      read={value}
      locale="zh-CN"
      busy={false}
      applied={null}
      onApply={() => undefined}
      onUndo={() => undefined}
      onDismiss={() => undefined}
      onReview={() => undefined}
      {...props}
    />
  )
}

describe('level impression band', () => {
  it('shows the six evidence slots and 再积累 N 篇 under five impressions', () => {
    const markup = render(
      read({
        impressions: [impression(0), impression(1), impression(2), impression(3)],
        remaining: 2
      })
    )

    expect(markup.match(/data-level-slot="filled"/g)).toHaveLength(4)
    expect(markup.match(/data-level-slot="empty"/g)).toHaveLength(2)
    expect(markup).toContain('再积累 2 篇')
    expect(markup).toContain('目标水平：B1')
    // The header is the goal alone; estimates stay labelled on the slots/aria.
    expect(markup).not.toContain('估算 · 目标水平')
    expect(markup).toContain('最近 6 篇的首次估算')
    expect(markup).toContain('首次估算 ·')
    expect(markup).not.toContain('提高到')
  })

  it('keeps six dashed slots for an empty profile and never computes an average', () => {
    const markup = render(read())

    expect(markup.match(/data-level-slot="empty"/g)).toHaveLength(6)
    expect(markup).toContain('再积累 6 篇')
    expect(markup).not.toContain('%')
  })

  it('shows one quiet suggestion with the evidence, apply, and keep actions', () => {
    const markup = render(
      read({
        impressions: Array.from({ length: 6 }, (_, index) => impression(index)),
        remaining: 0,
        suggestion
      })
    )

    expect(markup).toContain('最近 6 篇里，有 5 篇的首次估算为 CEFR B2。你的目标水平是 B1。')
    expect(markup).toContain('提高到 B2')
    expect(markup).toContain('先不改')
    expect(markup).toContain('估算仅供参考，不会自动改动你的目标水平。')
    expect(markup).not.toContain('一次只调一档')
  })

  it('says the move is one band when the estimates point farther', () => {
    const markup = render(
      read({
        impressions: Array.from({ length: 6 }, (_, index) => impression(index, 'C1')),
        remaining: 0,
        suggestion: { ...suggestion, evidenceLevel: 'C1' }
      })
    )

    expect(markup).toContain('有 5 篇的首次估算为 CEFR C1')
    expect(markup).toContain('提高到 B2')
    expect(markup).toContain('一次只提高一档')
  })

  it('offers 重新查看 while the suggestion is dismissed', () => {
    const markup = render(
      read({
        impressions: Array.from({ length: 6 }, (_, index) => impression(index)),
        dismissal: { at: '2026-11-20T00:00:00.000Z', framework: 'cefr', level: 'B2' },
        dismissed: true
      })
    )

    expect(markup).toContain('重新查看')
    expect(markup).toContain('已先不改')
    expect(markup).not.toContain('提高到 B2')
  })

  it('offers 撤销 after an applied level', () => {
    const markup = render(read({ goalLevel: { framework: 'cefr', level: 'B2' } }), {
      applied: { from: { framework: 'cefr', level: 'B1' }, to: { framework: 'cefr', level: 'B2' } }
    })

    expect(markup).toContain('目标水平已改为 B2。')
    expect(markup).toContain('撤销')
  })

  it('authors the English band instead of falling back', async () => {
    await i18n.changeLanguage('en')
    const markup = render(
      read({
        impressions: Array.from({ length: 6 }, (_, index) => impression(index)),
        remaining: 0,
        suggestion
      }),
      { locale: 'en' }
    )

    expect(markup).toContain('The first analyses of 5 of your last 6 essays put you at CEFR B2')
    expect(markup).toContain('Your goal level is B1.')
    expect(markup).toContain('Goal level: B1')
    expect(markup).not.toContain('Estimated · Goal level')
    expect(markup).toContain('First analysis ·')
    expect(markup).toContain('Raise goal to B2')
    expect(markup).toContain('Not now')
    await i18n.changeLanguage('zh-CN')
  })
})
