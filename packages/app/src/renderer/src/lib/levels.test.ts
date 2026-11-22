import { describe, expect, it } from 'vitest'
import { bareLevelLabel, qualifiedLevelLabel } from './levels'

describe('framework-qualified level labels', () => {
  it('prefixes CEFR, whose catalog labels are bare codes', () => {
    expect(qualifiedLevelLabel('cefr', 'B2', 'zh')).toBe('CEFR B2')
    expect(qualifiedLevelLabel('cefr', 'B1', 'en')).toBe('CEFR B1')
  })

  it('does not double the frameworks that already name themselves', () => {
    expect(qualifiedLevelLabel('jlpt', 'N2', 'zh')).toBe('JLPT N2')
    expect(qualifiedLevelLabel('hsk', '5', 'en')).toBe('HSK 5')
    expect(qualifiedLevelLabel('topik', '3', 'zh')).toBe('TOPIK 3')
    expect(qualifiedLevelLabel('hsk', '7-9', 'zh')).toBe('HSK 7–9')
  })

  it('keeps an unknown code readable instead of throwing', () => {
    expect(qualifiedLevelLabel('cefr', 'Z9', 'zh')).toBe('CEFR Z9')
  })
})

describe('bare level labels', () => {
  it('drops the framework from an action or current selection', () => {
    expect(bareLevelLabel('cefr', 'B2', 'zh')).toBe('B2')
    expect(bareLevelLabel('jlpt', 'N2', 'en')).toBe('N2')
    expect(bareLevelLabel('hsk', '5', 'zh')).toBe('5')
    expect(bareLevelLabel('hsk', '7-9', 'zh')).toBe('7–9')
  })

  it('leaves an unknown code readable', () => {
    expect(bareLevelLabel('cefr', 'Z9', 'zh')).toBe('Z9')
  })
})
