import { describe, expect, it } from 'vitest'
import {
  MODEL_TEXT_MAX_CHARS,
  ModelTextOutputSchema,
  ModelTextSchema,
  assessModelText,
  modelTextHitLengthCap,
  orderModelNotes
} from './model-text'

const longText = Array.from({ length: 120 }, (_, index) => `Sentence number ${index} here.`).join(
  ' '
)

describe('ModelTextOutputSchema', () => {
  it('accepts a complete model text with teaching notes', () => {
    const parsed = ModelTextOutputSchema.parse({
      modelText: longText,
      notesL1: ['「Sentence number 3 here.」uses a clear topic sentence.']
    })
    expect(parsed.modelText).toBe(longText)
  })

  it('rejects an empty model text', () => {
    expect(ModelTextOutputSchema.safeParse({ modelText: '  ', notesL1: [] }).success).toBe(false)
  })

  it('rejects a note over the cap', () => {
    expect(
      ModelTextOutputSchema.safeParse({ modelText: longText, notesL1: ['x'.repeat(401)] }).success
    ).toBe(false)
  })
})

describe('assessModelText', () => {
  it('passes a plausible complete text at the target length', () => {
    const result = assessModelText({
      text: longText,
      notesL1: ['「Sentence number 3 here.」anchors the paragraph.'],
      unit: 'word',
      targetWords: 150
    })
    expect(result.complete).toBe(true)
    expect(result.droppedNotes).toEqual([])
  })

  it('rejects a text far below the topic target as incomplete', () => {
    const result = assessModelText({
      text: 'Only a few words here.',
      notesL1: [],
      unit: 'word',
      targetWords: 150
    })
    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('too-short')
  })

  it('rejects placeholder text', () => {
    const result = assessModelText({
      text: 'placeholder text',
      notesL1: [],
      unit: 'word',
      targetWords: 20
    })
    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('placeholder')
  })

  it('rejects a text far beyond the target length', () => {
    const result = assessModelText({
      text: longText.repeat(6),
      notesL1: [],
      unit: 'word',
      targetWords: 100
    })
    expect(result.complete).toBe(false)
    expect(result.reasons).toContain('too-long')
  })

  it('drops only the note quoting absent model text', () => {
    const result = assessModelText({
      text: longText,
      notesL1: [
        '「Sentence number 3 here.」is real.',
        '「This exact phrase never appears in the model.」is invented.'
      ],
      unit: 'word',
      targetWords: 150
    })
    expect(result.complete).toBe(true)
    expect(result.droppedNotes.map((note) => note.index)).toEqual([1])
  })

  it('drops a placeholder note without rejecting the model text', () => {
    const result = assessModelText({
      text: longText,
      notesL1: ['placeholder'],
      unit: 'word',
      targetWords: 150
    })
    expect(result.complete).toBe(true)
    expect(result.droppedNotes.map((note) => note.index)).toEqual([0])
  })

  it('counts CJK characters against a character target', () => {
    const result = assessModelText({
      text: '这是一篇足够长的中文示范文章，用于检查长度守卫是否按字数计数。'.repeat(4),
      notesL1: [],
      unit: 'character',
      targetWords: 100
    })
    expect(result.complete).toBe(true)
  })
})

describe('modelTextHitLengthCap', () => {
  it('flags text exactly at the cap', () => {
    expect(modelTextHitLengthCap('a'.repeat(MODEL_TEXT_MAX_CHARS), [])).toBe(true)
  })

  it('flags a note exactly at the note cap', () => {
    expect(modelTextHitLengthCap(longText, ['n'.repeat(400)])).toBe(true)
  })

  it('passes ordinary prose', () => {
    expect(modelTextHitLengthCap(longText, ['short note'])).toBe(false)
  })
})

describe('orderModelNotes', () => {
  it('orders notes by where their quote occurs in the model text', () => {
    const ordered = orderModelNotes({
      text: longText,
      notesL1: [
        '「Sentence number 90 here.」comes late.',
        '「Sentence number 3 here.」comes early.'
      ]
    })
    expect(ordered[0]).toContain('early')
    expect(ordered[1]).toContain('late')
  })
})

describe('ModelTextSchema', () => {
  it('parses a stored model text with its topic snapshot and basis', () => {
    const parsed = ModelTextSchema.parse({
      topicKey: 'topic-1',
      topic: {
        key: 'topic-1',
        title: 'Email to a teacher',
        prompt: 'Write an email asking for an extension.',
        whyL1: '',
        generatedAt: '2026-12-21T00:00:00.000Z'
      },
      text: longText,
      notesL1: [],
      goalLevel: { framework: 'cefr', level: 'B2' },
      guidance: 'more formal',
      model: 'test-model',
      generatedAt: '2026-12-21T01:00:00.000Z',
      promptVersion: '2026-12-21.2',
      basis: {
        l1: 'zh-Hans',
        targetLanguage: 'en',
        unit: 'word',
        targetWords: 120
      }
    })
    expect(parsed.topicKey).toBe('topic-1')
    expect(parsed.guidance).toBe('more formal')
  })
})
