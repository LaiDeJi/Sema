import { describe, expect, it } from 'vitest'
import type { JournalCategoryRow, JournalGroup, JournalIssueRow } from '@sema/shared'
import { bandRows, journalRangeKey, paginateJournalGroups } from './journal'

function row(category: string, count: number): JournalCategoryRow {
  return { category, count, bucketCounts: [count] }
}

const categories = [
  row('时态', 9),
  row('用词', 8),
  row('介词', 7),
  row('标点', 6),
  row('语序', 5),
  row('搭配', 4),
  row('拼写', 3),
  row('冠词', 2)
]

describe('long ledger paging', () => {
  function rows(prefix: string, count: number): JournalIssueRow[] {
    return Array.from(
      { length: count },
      (_, index) => ({ eventId: `${prefix}-${index}` }) as JournalIssueRow
    )
  }

  const timeGroups: JournalGroup[] = [
    { key: '2026-11', kind: 'month', year: 2026, month: 11, count: 30, rows: rows('a', 30) },
    { key: '2026-10', kind: 'month', year: 2026, month: 10, count: 30, rows: rows('b', 30) }
  ]

  it('renders one page and reports the rest without changing group counts', () => {
    const page = paginateJournalGroups(timeGroups, 50, new Set())

    expect(page.groups.map((group) => group.rows.length)).toEqual([30, 20])
    expect(page.groups.map((group) => group.count)).toEqual([30, 30])
    expect(page.hidden).toBe(10)
  })

  it('does not let a collapsed category group consume the page', () => {
    const categoryGroups: JournalGroup[] = [
      {
        key: '时态',
        kind: 'category',
        category: '时态',
        count: 30,
        rows: rows('a', 30)
      },
      {
        key: '用词',
        kind: 'category',
        category: '用词',
        count: 30,
        rows: rows('b', 30)
      }
    ]

    const page = paginateJournalGroups(categoryGroups, 50, new Set(['用词']))

    expect(page.groups.find((group) => group.key === '用词')?.rows).toHaveLength(30)
    expect(page.hidden).toBe(0)
  })
})

describe('stats band rows', () => {
  it('shows the top six and the tail as 另有 N 类 · M 条', () => {
    const band = bandRows({ categories, other: { categories: 2, count: 5 } }, null)
    expect(band.rows.map((entry) => entry.category)).toEqual([
      '时态',
      '用词',
      '介词',
      '标点',
      '语序',
      '搭配'
    ])
    expect(band.other).toEqual({ categories: 2, count: 5 })
  })

  it('adds a selected category that sits below the top six and narrows the tail', () => {
    const band = bandRows({ categories, other: { categories: 2, count: 5 } }, '拼写')
    expect(band.rows.map((entry) => entry.category)).toEqual([
      '时态',
      '用词',
      '介词',
      '标点',
      '语序',
      '搭配',
      '拼写'
    ])
    expect(band.other).toEqual({ categories: 1, count: 2 })
  })

  it('does not duplicate a selected category inside the top six', () => {
    const band = bandRows({ categories, other: { categories: 2, count: 5 } }, '用词')
    expect(band.rows).toHaveLength(6)
    expect(band.other).toEqual({ categories: 2, count: 5 })
  })

  it('ignores a selected string that is no longer in the range', () => {
    const band = bandRows({ categories, other: { categories: 2, count: 5 } }, '已消失')
    expect(band.rows).toHaveLength(6)
    expect(band.other).toEqual({ categories: 2, count: 5 })
  })
})

describe('journal range key', () => {
  it('maps every range to its one copy key', () => {
    expect(journalRangeKey('8w')).toBe('journal.range8w')
    expect(journalRangeKey('6m')).toBe('journal.range6m')
    expect(journalRangeKey('all')).toBe('journal.rangeAll')
  })
})
