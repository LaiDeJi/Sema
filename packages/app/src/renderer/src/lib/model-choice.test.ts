import { describe, expect, it } from 'vitest'
import { chooseDefaultModel, looksNonChatModel } from './model-choice'

describe('default model choice', () => {
  it('skips embedding, audio, and image models', () => {
    expect(
      chooseDefaultModel(['text-embedding-3-small', 'whisper-1', 'gpt-image-1', 'gpt-4o'])
    ).toBe('gpt-4o')
    expect(chooseDefaultModel(['bge-m3', 'qwen-plus'])).toBe('qwen-plus')
  })

  it('keeps vision-capable chat models', () => {
    expect(looksNonChatModel('glm-4.5v')).toBe(false)
    expect(looksNonChatModel('qwen3-vl-plus')).toBe(false)
  })

  it('falls back to the first model when every id looks non-chat', () => {
    expect(chooseDefaultModel(['whisper-1', 'text-embedding-3-small'])).toBe('whisper-1')
  })

  it('has no default for an empty list', () => {
    expect(chooseDefaultModel([])).toBeUndefined()
  })
})
