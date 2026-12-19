import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import {
  canAutoFetchModelCatalog,
  chooseDefaultModel,
  effortLabel,
  looksNonChatModel,
  savedModelCatalog,
  savedModelEfforts
} from './model-choice'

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

describe('saved model catalog hydration', () => {
  it('returns null when no validated catalog was saved', () => {
    expect(savedModelCatalog(null)).toBeNull()
    expect(savedModelCatalog({})).toBeNull()
    expect(savedModelCatalog({ modelCatalog: { models: [] } })).toBeNull()
  })

  it('returns the saved list for both model pickers', () => {
    expect(savedModelCatalog({ modelCatalog: { models: ['deepseek-chat'] } })).toEqual([
      'deepseek-chat'
    ])
  })

  it('returns saved endpoint efforts, or an empty map', () => {
    expect(savedModelEfforts(null)).toEqual({})
    expect(savedModelEfforts({})).toEqual({})
    expect(
      savedModelEfforts({
        modelCatalog: { models: ['m'], efforts: { m: ['low'] } }
      })
    ).toEqual({ m: ['low'] })
  })
})

describe('auto-fetch catalog guard', () => {
  it('allows a saved connection with its key and a local one without', () => {
    expect(canAutoFetchModelCatalog({ requiresKey: true, hasKey: true })).toBe(true)
    expect(canAutoFetchModelCatalog({ requiresKey: false, hasKey: false })).toBe(true)
  })

  it('skips no connection and a remote connection without its key', () => {
    expect(canAutoFetchModelCatalog(null)).toBe(false)
    expect(canAutoFetchModelCatalog({ requiresKey: true, hasKey: false })).toBe(false)
  })
})

describe('effort labels', () => {
  const t = ((key: string) => key) as unknown as TFunction

  it('translates known ids and shows unknown provider ids verbatim', () => {
    expect(effortLabel(t, 'high')).toBe('connection.effort.high')
    expect(effortLabel(t, 'turbo')).toBe('turbo')
  })
})
