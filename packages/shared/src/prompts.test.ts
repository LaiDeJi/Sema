import { describe, expect, it } from 'vitest'
import {
  buildDrillGenerationMessages,
  buildDrillJudgeMessages,
  buildFeedbackMessages,
  buildSecondOpinionMessages,
  buildTopicMessages
} from './prompts'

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

  it('names the default variety for a language with a curated split', () => {
    const { system } = buildFeedbackMessages({ ...input, targetLanguage: 'en' })
    expect(system).toContain('American English')
    expect(system).toMatch(/spelling and punctuation/i)
  })

  it('uses the stored variety and asks for an ordinary issue when varieties mix', () => {
    const { system } = buildFeedbackMessages({
      ...input,
      targetLanguage: 'en',
      targetVariety: 'en-GB'
    })
    expect(system).toContain('British English')
    expect(system).toContain('another variety')
    expect(system).toContain('简体中文')
  })

  it('adds no variety line for languages without a curated split', () => {
    const { system } = buildFeedbackMessages({
      ...input,
      targetLanguage: 'ja',
      level: { framework: 'jlpt', level: 'N3' }
    })
    expect(system).not.toContain('variety')
  })

  it('forbids echoing the language name as feedback content', () => {
    const { system } = buildFeedbackMessages(input)
    expect(system).toContain('never output a language name by itself')
    expect(system).toContain('Write a real, useful sentence')
  })

  it('forbids placeholders, bare test words, single letters, and field meta comments', () => {
    const { system } = buildFeedbackMessages(input)
    expect(system).toContain('Never output a bare test word, a single letter, a placeholder')
    expect(system).toContain('a field name, a JSON key, or a note about the schema')
    expect(system).toContain('`summaryL1`')
    expect(system).toContain('`explanationL1`')
    expect(system).toContain('请确认字段名')
    expect(system).toContain('Do not ask for confirmation')
    expect(system).toContain('A real sentence may mention a test')
  })

  it('asks for exact quotes and occurrences, never model-computed offsets', () => {
    const { system } = buildFeedbackMessages(input)
    expect(system).toMatch(/exact substring/i)
    expect(system).toMatch(/occurrence/i)
    expect(system).not.toMatch(/character offsets|string indices|slice\(/i)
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

describe('drill generation prompt', () => {
  const input = {
    l1: '简体中文',
    targetLanguage: 'English',
    level: { framework: 'cefr', level: 'B1' } as const,
    exercises: [
      {
        sourceEventId: 'e1',
        category: '时态',
        sentence: 'Yesterday I go to a coffee shop.',
        targetStart: 12,
        targetEnd: 14
      },
      {
        sourceEventId: 'e2',
        category: '冠词',
        sentence: 'I saw a elephant.',
        targetStart: 6,
        targetEnd: 7
      }
    ]
  }

  it('names the L1, target language, and level', () => {
    const { system } = buildDrillGenerationMessages(input)
    expect(system).toContain('简体中文')
    expect(system).toContain('English')
    expect(system).toContain('CEFR B1')
  })

  it('asks for one instruction per selected event, in L1, with no fix', () => {
    const { system, prompt } = buildDrillGenerationMessages(input)
    expect(system).toMatch(/one (short )?instruction per/i)
    expect(system).toMatch(/never (state|include|give).*(fix|replacement|correct)/i)
    expect(prompt).toContain('e1')
    expect(prompt).toContain('e2')
    expect(prompt).toContain('时态')
    expect(prompt).toContain('Yesterday I [[[go]]] to a coffee shop.')
    expect(prompt).toContain('I saw [[[a]]] elephant.')
  })
})

describe('drill judge prompt', () => {
  const input = {
    l1: '简体中文',
    targetLanguage: 'English',
    level: { framework: 'cefr', level: 'B1' } as const,
    category: '时态',
    sentence: 'Yesterday I go to a coffee shop.',
    targetStart: 12,
    targetEnd: 14,
    answer: 'Yesterday I went to a coffee shop.',
    suggestedFix: 'went'
  }

  it('states the two criteria and that other errors do not count', () => {
    const { system } = buildDrillJudgeMessages(input)
    expect(system).toContain('meaning')
    expect(system).toMatch(/underlined|target span/i)
    expect(system).toMatch(/other (errors|issues).*(do not|don't) count/i)
    expect(system).toContain('solved')
    expect(system).toContain('partial')
    expect(system).toContain('offTarget')
    expect(system).not.toContain('skipped')
    expect(system).toMatch(/never rewrite|no rewrite/i)
    expect(system).toContain('简体中文')
  })

  it('puts the immutable sentence, the span, and the answer in the prompt', () => {
    const { prompt } = buildDrillJudgeMessages(input)
    expect(prompt).toContain('[[[go]]]')
    expect(prompt).toContain('Yesterday I went to a coffee shop.')
    expect(prompt).toContain('went')
    expect(prompt).toContain('时态')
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
