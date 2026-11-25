import { describe, expect, it } from 'vitest'
import {
  FrameworkSchema,
  LEVEL_FRAMEWORKS,
  LevelRefSchema,
  LevelSchema,
  defaultLevelForLanguage,
  frameworkById,
  frameworkForLanguage,
  levelFor,
  suggestedPracticeMinimum
} from './levels'

describe('level catalog', () => {
  it('has the four settled frameworks', () => {
    expect(LEVEL_FRAMEWORKS.map((framework) => framework.id)).toEqual([
      'hsk',
      'jlpt',
      'topik',
      'cefr'
    ])
  })

  it('scales Chinese on HSK 3.0, 1-6 plus the combined 7-9 band', () => {
    const hsk = frameworkById('hsk')
    expect(hsk.levels.map((level) => level.code)).toEqual(['1', '2', '3', '4', '5', '6', '7-9'])
    expect(hsk.targetLanguages).toEqual(['zh-Hans', 'zh-Hant'])
    expect(hsk.levels[6]?.label).toEqual({ zh: 'HSK 7–9', en: 'HSK 7–9' })
  })

  it('scales Japanese on JLPT N5-N1 and Korean on TOPIK 1-6', () => {
    expect(frameworkById('jlpt').levels.map((level) => level.code)).toEqual([
      'N5',
      'N4',
      'N3',
      'N2',
      'N1'
    ])
    expect(frameworkById('topik').levels.map((level) => level.code)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6'
    ])
    expect(frameworkById('jlpt').targetLanguages).toEqual(['ja'])
    expect(frameworkById('topik').targetLanguages).toEqual(['ko'])
  })

  it('falls back to CEFR A1-C2 for every other target', () => {
    const cefr = frameworkById('cefr')
    expect(cefr.levels.map((level) => level.code)).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])
    expect(cefr.targetLanguages).toEqual([])

    expect(frameworkForLanguage('en').id).toBe('cefr')
    expect(frameworkForLanguage('ru').id).toBe('cefr')
    expect(frameworkForLanguage('el').id).toBe('cefr')
    expect(frameworkForLanguage('zh-Hans').id).toBe('hsk')
    expect(frameworkForLanguage('ja').id).toBe('jlpt')
    expect(frameworkForLanguage('ko').id).toBe('topik')
  })

  it('carries zh + en labels and descriptors for every code', () => {
    expect(levelFor('hsk', '5')).toEqual({
      code: '5',
      label: { zh: 'HSK 5', en: 'HSK 5' },
      descriptor: { zh: '中高级', en: 'Upper-intermediate' }
    })
    expect(levelFor('hsk', '3').descriptor).toEqual({ zh: '初级', en: 'Elementary' })
    expect(levelFor('jlpt', 'N3').descriptor).toEqual({ zh: '中级', en: 'Intermediate' })
    expect(levelFor('cefr', 'B1').label).toEqual({ zh: 'B1', en: 'B1' })
    expect(levelFor('cefr', 'C2').descriptor).toEqual({ zh: '精通', en: 'Mastery' })
  })

  it('resets each scale to its middle band', () => {
    expect(LEVEL_FRAMEWORKS.map((framework) => framework.middle)).toEqual(['5', 'N3', '3', 'B1'])
    expect(defaultLevelForLanguage('zh-Hant')).toEqual({ framework: 'hsk', level: '5' })
    expect(defaultLevelForLanguage('ja')).toEqual({ framework: 'jlpt', level: 'N3' })
    expect(defaultLevelForLanguage('ko')).toEqual({ framework: 'topik', level: '3' })
    expect(defaultLevelForLanguage('en')).toEqual({ framework: 'cefr', level: 'B1' })
  })

  it('uses Sema practice minimums, not official exam requirements', () => {
    const targetsFor = (id: 'hsk' | 'jlpt' | 'topik' | 'cefr'): number[] =>
      frameworkById(id).levels.map((level) => suggestedPracticeMinimum(id, level.code))

    expect(targetsFor('cefr')).toEqual([30, 50, 100, 150, 220, 300])
    expect(targetsFor('hsk')).toEqual([20, 40, 60, 80, 120, 200, 400])
    expect(targetsFor('jlpt')).toEqual([50, 80, 120, 160, 200])
    expect(targetsFor('topik')).toEqual([40, 80, 120, 200, 300, 500])
    expect(suggestedPracticeMinimum('cefr', 'B1')).toBe(100)
    expect(suggestedPracticeMinimum('cefr', 'A2')).toBe(50)
    expect(suggestedPracticeMinimum('hsk', '3')).toBe(60)
  })

  it('keeps every practice minimum aligned with its level codes', () => {
    for (const framework of LEVEL_FRAMEWORKS) {
      expect(Object.keys(framework.practiceMinimums)).toEqual(
        framework.levels.map((level) => level.code)
      )
    }
  })

  it('parses the catalog with its schemas', () => {
    expect(FrameworkSchema.array().parse(LEVEL_FRAMEWORKS)).toHaveLength(4)
    expect(LevelSchema.parse(levelFor('topik', '4')).code).toBe('4')
  })

  it('gives profiles and estimates a framework-qualified level reference', () => {
    expect(LevelRefSchema.parse({ framework: 'jlpt', level: 'N2' })).toEqual({
      framework: 'jlpt',
      level: 'N2'
    })
    expect(LevelRefSchema.safeParse({ framework: 'other', level: 'B1' }).success).toBe(false)
  })
})
