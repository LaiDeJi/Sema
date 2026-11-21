import { describe, expect, it } from 'vitest'
import { buildFeedbackMessages, buildSecondOpinionMessages, buildTopicMessages } from './prompts'

describe('feedback prompt', () => {
  const input = {
    text: 'Last weekend I go to a coffee shop.',
    l1: '简体中文',
    targetLanguage: 'English',
    level: { framework: 'cefr', level: 'B1' } as const,
    scenarios: ['daily diary']
  }

  it('names the L1, target language, and framework-qualified level', () => {
    const { system } = buildFeedbackMessages(input)
    expect(system).toContain('简体中文')
    expect(system).toContain('English')
    expect(system).toContain('CEFR B1')
  })

  it('asks for exact offsets and lists the framework scale for the estimate', () => {
    const { system } = buildFeedbackMessages(input)
    expect(system).toContain('start')
    expect(system).toContain('end')
    expect(system).toMatch(/exact|slice/i)
    for (const code of ['A2', 'B1', 'B2', 'C1']) expect(system).toContain(code)
    expect(system).not.toContain('HSK')
  })

  it('keeps the reviewed text in the user prompt', () => {
    expect(buildFeedbackMessages(input).prompt).toContain(input.text)
  })

  it('uses the target framework for a Chinese profile', () => {
    const { system } = buildFeedbackMessages({
      ...input,
      targetLanguage: '简体中文',
      level: { framework: 'hsk', level: '5' }
    })
    expect(system).toContain('HSK 5')
    expect(system).toContain('7-9')
  })
})

describe('topic prompt', () => {
  it('shapes topics around weak categories when they exist', () => {
    const { prompt } = buildTopicMessages({
      l1: '简体中文',
      targetLanguage: 'English',
      level: { framework: 'cefr', level: 'B1' },
      scenarios: ['daily diary'],
      weakCategories: ['时态', '介词']
    })
    expect(prompt).toContain('时态')
    expect(prompt).toContain('介词')
  })
})

describe('second-opinion prompt', () => {
  const input = {
    sentence: 'Last weekend I go to a coffee shop.',
    target: 'go',
    l1: '简体中文'
  }

  it('sends only the stored sentence, its marked span, and the L1', () => {
    const { system, prompt } = buildSecondOpinionMessages(input)
    expect(system).toContain('简体中文')
    expect(prompt).toContain(input.sentence)
    expect(prompt).toContain('go')
    // The snapshot is deliberately only this much: no document, category,
    // suggested fix, or explanation is sent with the second opinion.
    expect(prompt).not.toContain('时态')
    expect(prompt).not.toContain('went')
  })

  it('asks for a false-positive verdict and an L1 reason only on disagreement', () => {
    const { system } = buildSecondOpinionMessages(input)
    expect(system).toMatch(/not an error|false positive/i)
    expect(system).toMatch(/reason/i)
    expect(system).toMatch(/agrees/i)
    expect(system).toContain('简体中文')
  })
})
