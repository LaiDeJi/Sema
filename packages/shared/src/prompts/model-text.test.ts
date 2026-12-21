import { describe, expect, it } from 'vitest'
import { buildModelAttemptNoteMessages, buildModelTextMessages } from './model-text'

const base = {
  l1: 'zh-Hans',
  targetLanguage: 'en',
  level: { framework: 'cefr', level: 'B2' } as const,
  scenarios: ['daily']
}

describe('buildModelTextMessages', () => {
  it('fences the topic as task data and asks for a complete model text', () => {
    const messages = buildModelTextMessages({
      ...base,
      topicPrompt: 'Write an email asking your teacher for an extension.',
      topicTitle: 'Asking for more time',
      unit: 'word',
      targetWords: 120
    })
    expect(messages.system).toContain('complete model text')
    expect(messages.system).toContain('Never output an issues array')
    expect(messages.prompt).toContain('Topic assignment (the text must fulfil it)')
    expect(messages.prompt).toContain('Write an email asking your teacher for an extension.')
    expect(messages.system).toContain('Aim for about 120 words')
  })

  it('honors guidance only within the requirements and caps it at 200 chars', () => {
    const messages = buildModelTextMessages({
      ...base,
      topicPrompt: 'Write an essay about cities.',
      guidance: ` ${'很正式地写，'.repeat(60)} `
    })
    expect(messages.system).toContain('the requirements above always win')
    expect(messages.prompt).toContain('Learner guidance for this generation')
    const guidanceBlock = messages.prompt.split('Learner guidance')[1] ?? ''
    expect(guidanceBlock.length).toBeLessThan(400)
  })

  it('never sends a learner draft: there is no draft field to fence', () => {
    const messages = buildModelTextMessages({ ...base, topicPrompt: 'Describe your town.' })
    expect(messages.prompt).not.toContain('Original draft')
    expect(messages.prompt).not.toContain('learner draft')
  })
})

describe('buildModelAttemptNoteMessages', () => {
  it('asks for one short note with no rewrite, verdict, or score path', () => {
    const messages = buildModelAttemptNoteMessages({
      ...base,
      topicPrompt: 'Write an email.',
      modelText: 'Dear teacher, may I have one more day?',
      attempt: 'Dear teacher, may I have one more days?'
    })
    expect(messages.system).toContain('one short note')
    expect(messages.system).toContain('Never rewrite')
    expect(messages.system).toContain('Do not give a verdict, a score')
    expect(messages.prompt).toContain('The learner’s typed version')
  })
})
