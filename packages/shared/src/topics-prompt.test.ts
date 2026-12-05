import { describe, expect, it } from 'vitest'
import { buildTopicBatchMessages } from './prompts'

describe('topic batch prompt', () => {
  const input = {
    l1: '简体中文',
    targetLanguage: 'en',
    level: { framework: 'cefr', level: 'B1' } as const,
    targetWords: 100,
    unit: 'word' as const,
    scenarios: [
      { kind: 'preset', id: 'daily' } as const,
      { kind: 'preset', id: 'email' } as const,
      { kind: 'preset', id: 'travel' } as const
    ],
    slots: [
      { scenario: { kind: 'preset', id: 'daily' } as const, focusCategory: '时态' },
      { scenario: { kind: 'preset', id: 'email' } as const, focusCategory: '用词' },
      { scenario: { kind: 'preset', id: 'travel' } as const, focusCategory: '冠词' }
    ],
    topCategories: [
      { category: '时态', count: 9 },
      { category: '用词', count: 4 },
      { category: '冠词', count: 2 }
    ],
    usedTopicCount: 4,
    avoidTitles: ['A used market story'],
    excludePrompts: ['Describe your morning routine.'],
    refinement: null,
    journalEmpty: false
  }

  it('assigns each row its scenario and focus in frequency order', () => {
    const { prompt } = buildTopicBatchMessages(input)
    expect(prompt).toContain('Everyday story')
    expect(prompt).toContain('Work email')
    expect(prompt).toContain('Travel notes')
    expect(prompt.indexOf('时态')).toBeLessThan(prompt.indexOf('用词'))
    expect(prompt.indexOf('用词')).toBeLessThan(prompt.indexOf('冠词'))
  })

  it('states the language split, level, and level-table target length', () => {
    const { system, prompt } = buildTopicBatchMessages(input)
    expect(system).toContain('English')
    expect(system).toContain('简体中文')
    expect(system).toContain('CEFR B1')
    expect(prompt).toContain('practice target: 100 words')
    expect(system).toContain('The learner writes 100 words')
    expect(system).toContain("not the brief's length")
  })

  it('keeps each word-counted brief on a soft budget under the validation cap', () => {
    const { system } = buildTopicBatchMessages(input)
    expect(system).toMatch(/under about 150 words/iu)
    expect(system).toContain('900 characters')
  })

  it('uses a character budget for character-counted targets', () => {
    const { system } = buildTopicBatchMessages({
      ...input,
      targetLanguage: 'zh-Hans',
      level: { framework: 'hsk', level: '3' },
      targetWords: 60,
      unit: 'character'
    })
    expect(system).toMatch(/under about 400 characters/iu)
    expect(system).not.toContain('150 words')
  })

  it('lists the visible prompt and used titles as freshness exclusions', () => {
    const { prompt } = buildTopicBatchMessages(input)
    expect(prompt).toContain('Describe your morning routine.')
    expect(prompt).toContain('A used market story')
    expect(prompt).toContain('4')
  })

  it('asks for an L1 why line and a required topic-specific example opening', () => {
    const { system } = buildTopicBatchMessages(input)
    expect(system).toMatch(/whyL1.*first language/u)
    expect(system).toMatch(/starter\.text.*example opening sentence.*specific topic/u)
    expect(system).toMatch(/required starter/u)
    expect(system).toMatch(/never inserted/u)
  })

  it('names the stored written variety in the target-language output', () => {
    const { system } = buildTopicBatchMessages({ ...input, targetVariety: 'en-GB' })
    expect(system).toContain('British English')
    expect(system).toMatch(/title, prompt, and starter\.text/u)
    expect(system).toMatch(/do not mix in another variety/u)
  })

  it('names the default variety when the profile stores none', () => {
    expect(buildTopicBatchMessages(input).system).toContain('American English')
  })

  it('adds no variety instruction for a language without a curated split', () => {
    const { system } = buildTopicBatchMessages({
      ...input,
      targetLanguage: 'ja',
      level: { framework: 'jlpt', level: 'N3' },
      targetWords: 150
    })
    expect(system).not.toContain('variety')
  })

  it('drops category claims when the journal is empty', () => {
    const { prompt, system } = buildTopicBatchMessages({
      ...input,
      topCategories: [],
      slots: input.slots.map((slot) => ({ ...slot, focusCategory: null })),
      journalEmpty: true
    })
    expect(prompt).not.toContain('时态')
    expect(system).toMatch(/journal is empty/iu)
    expect(system).toMatch(/level and the scenario/iu)
  })

  it('carries a free-text refinement verbatim and never invents a scenario for it', () => {
    const { prompt } = buildTopicBatchMessages({
      ...input,
      slots: [
        { scenario: null, focusCategory: '时态' },
        { scenario: null, focusCategory: '用词' }
      ],
      refinement: { kind: 'request', text: '写一封邮件，说明项目延期' }
    })
    expect(prompt).toContain('写一封邮件，说明项目延期')
  })
})
