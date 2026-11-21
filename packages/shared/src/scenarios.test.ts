import { describe, expect, it } from 'vitest'
import { SCENARIOS, ScenarioIdSchema, ScenarioSchema, scenarioById } from './scenarios'

describe('scenario catalog', () => {
  it('has the six settled presets in order', () => {
    expect(SCENARIOS.map((scenario) => scenario.id)).toEqual([
      'daily',
      'email',
      'opinion',
      'travel',
      'story',
      'chart'
    ])
    expect(SCENARIOS.map((scenario) => scenario.label.zh)).toEqual([
      '日常记叙',
      '工作邮件',
      '观点议论',
      '旅行随笔',
      '故事创作',
      '图表描述'
    ])
    expect(SCENARIOS.map((scenario) => scenario.label.en)).toEqual([
      'Everyday story',
      'Work email',
      'Opinion essay',
      'Travel notes',
      'Short story',
      'Chart description'
    ])
  })

  it('looks scenarios up by id', () => {
    expect(scenarioById('chart').label.zh).toBe('图表描述')
  })

  it('parses the catalog and rejects unknown ids', () => {
    expect(ScenarioSchema.array().parse(SCENARIOS)).toHaveLength(6)
    expect(ScenarioIdSchema.parse('daily')).toBe('daily')
    expect(
      ScenarioSchema.safeParse({ id: 'other', label: { zh: '其他', en: 'Other' } }).success
    ).toBe(false)
  })
})
