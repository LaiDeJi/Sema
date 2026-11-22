import { describe, expect, it } from 'vitest'
import type { JournalCategoryRow } from '@sema/shared'
import { bandRows, journalRangeKey } from './journal'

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
