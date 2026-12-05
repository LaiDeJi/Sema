import { TOPIC_PROMPT_MAX } from '@sema/shared'
import { describe, expect, it } from 'vitest'
import type { ProfileSettings, TopicGenerationOutput } from '@sema/shared'
import { finalizeTopicBatch, prepareTopicBatch } from './batch'

const profile: ProfileSettings = {
  schemaVersion: 1,
  id: 'p1',
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: [
    { kind: 'preset', id: 'daily' },
    { kind: 'preset', id: 'email' },
    { kind: 'preset', id: 'travel' }
  ]
}

const categories = [
  { category: '时态', count: 9 },
  { category: '用词', count: 4 },
  { category: '冠词', count: 2 }
]

const output: TopicGenerationOutput = {
  candidates: [
    {
      title: 'A morning at the market',
      prompt: 'Describe a morning at a busy market. Say what you bought and who you met.',
      whyL1: '日常叙事加过去时，练你最常错的时态。',
      starter: {
        text: 'I had just arrived when the rain started.',
        glossL1: '我刚到，雨就下起来了。'
      }
    },
    {
      title: 'An email about a late project',
      prompt: 'Write an email to a coworker explaining why the project is late.',
      whyL1: '工作邮件里用清楚的时间表达。',
      starter: {
        text: 'I am writing to let you know the schedule has slipped.',
        glossL1: '我写信是想告诉你进度推迟了。'
      }
    },
    {
      title: 'A trip I almost took',
      prompt: 'Describe a trip you planned but did not take. Explain why it fell through.',
      whyL1: '旅行题材里自然出现冠词和地点表达。',
      starter: {
        text: 'We had booked the tickets, but the plan fell apart.',
        glossL1: '我们订了票，但计划泡汤了。'
      }
    }
  ]
}

const base = {
  profile,
  topCategories: categories,
  usedTopicKeys: ['used-1', 'used-2'],
  usedTopicTitles: ['A used market story'],
  usedTopicPrompts: ['Describe a used market story in detail.'],
  currentKeys: [],
  currentPrompts: [],
  request: {
    profileId: 'p1',
    count: 3 as const,
    excludeCurrentKeys: [] as string[],
    excludeTopicKeys: [] as string[]
  },
  now: '2026-11-22T08:00:00.000Z',
  newBatchId: () => 'batch-1',
  newCandidateKey: (() => {
    let index = 0
    return () => `candidate-${(index += 1)}`
  })()
}

describe('prepareTopicBatch', () => {
  it('builds the basis from the profile, the 8-week categories, and used topics', () => {
    const prepared = prepareTopicBatch(base)
    expect(prepared.basis).toEqual({
      level: { framework: 'cefr', level: 'B1' },
      l1: 'zh-Hans',
      targetLanguage: 'en',
      targetVariety: 'en-US',
      targetWords: 100,
      unit: 'word',
      scenarios: [
        { kind: 'preset', id: 'daily' },
        { kind: 'preset', id: 'email' },
        { kind: 'preset', id: 'travel' }
      ],
      topCategories: categories,
      usedTopicCount: 2,
      refinement: null
    })
    expect(prepared.excludePrompts).toEqual(['Describe a used market story in detail.'])
  })

  it('carries the stored variety into the basis and prompt', () => {
    const prepared = prepareTopicBatch({
      ...base,
      profile: { ...profile, targetVariety: 'en-GB' }
    })
    expect(prepared.basis.targetVariety).toBe('en-GB')
    expect(prepared.prompt.system).toContain('British English')
  })

  it('uses the language default variety when none is stored', () => {
    const prepared = prepareTopicBatch(base)
    expect(prepared.basis.targetVariety).toBe('en-US')
    expect(prepared.prompt.system).toContain('American English')
  })

  it('omits variety for a language without a curated split', () => {
    const japanese: ProfileSettings = {
      ...profile,
      targetLanguage: 'ja',
      level: { framework: 'jlpt', level: 'N3' },
      scenarios: []
    }
    const prepared = prepareTopicBatch({ ...base, profile: japanese })
    expect(prepared.basis.targetVariety).toBeUndefined()
    expect(prepared.prompt.system).not.toContain('variety')
  })

  it('uses the Sema practice minimum and the target script unit', () => {
    const chinese: ProfileSettings = {
      ...profile,
      targetLanguage: 'zh-Hans',
      level: { framework: 'hsk', level: '3' },
      scenarios: []
    }
    const prepared = prepareTopicBatch({ ...base, profile: chinese })
    expect(prepared.basis.targetWords).toBe(60)
    expect(prepared.basis.unit).toBe('character')
    expect(prepared.slots.every((slot) => slot.scenario === null)).toBe(true)
  })

  it('spreads three scenarios and the top categories in frequency order', () => {
    const prepared = prepareTopicBatch(base)
    expect(prepared.slots.map((slot) => slot.focusCategory)).toEqual(['时态', '用词', '冠词'])
    expect(prepared.slots.map((slot) => slot.scenario?.kind)).toEqual([
      'preset',
      'preset',
      'preset'
    ])
  })

  it('keeps a single-row reroll on its scenario and focus', () => {
    const prepared = prepareTopicBatch({
      ...base,
      request: {
        ...base.request,
        count: 1,
        scenarioId: 'email',
        focusCategory: '用词'
      }
    })
    expect(prepared.slots).toEqual([
      { scenario: { kind: 'preset', id: 'email' }, focusCategory: '用词' }
    ])
  })

  it('does not focus a category when the journal is empty', () => {
    const prepared = prepareTopicBatch({
      ...base,
      topCategories: [],
      usedTopicKeys: [],
      usedTopicTitles: [],
      usedTopicPrompts: []
    })
    expect(prepared.slots.every((slot) => slot.focusCategory === null)).toBe(true)
    expect(prepared.basis.topCategories).toEqual([])
  })
})

describe('finalizeTopicBatch', () => {
  it('attaches keys, the level target, and each slot scenario', () => {
    const prepared = prepareTopicBatch(base)
    const batch = finalizeTopicBatch(prepared, output)
    expect(batch?.id).toBe('batch-1')
    expect(batch?.createdAt).toBe(base.now)
    expect(batch?.candidates).toHaveLength(3)
    expect(batch?.candidates.map((candidate) => candidate.key)).toEqual([
      'candidate-1',
      'candidate-2',
      'candidate-3'
    ])
    expect(batch?.candidates[0]?.scenarioId).toBe('daily')
    expect(batch?.candidates[1]?.scenarioId).toBe('email')
    expect(batch?.candidates[0]?.focusCategory).toBe('时态')
    expect(batch?.candidates[0]?.targetWords).toBe(100)
    expect(batch?.candidates[0]?.unit).toBe('word')
    expect(batch?.candidates[0]?.starter?.text).toContain('rain')
  })

  it('returns a 0-topic batch as the empty outcome, not a padded batch', () => {
    const prepared = prepareTopicBatch(base)
    expect(finalizeTopicBatch(prepared, { candidates: [] })).toBeNull()
  })

  it('truncates extra candidates and keeps fewer candidates as returned', () => {
    const one = prepareTopicBatch({ ...base, request: { ...base.request, count: 1 } })
    expect(finalizeTopicBatch(one, output)?.candidates).toHaveLength(1)
    const two = finalizeTopicBatch(prepareTopicBatch(base), {
      candidates: output.candidates.slice(0, 2)
    })
    expect(two?.candidates).toHaveLength(2)
    expect(finalizeTopicBatch(prepareTopicBatch(base), { candidates: [] })).toBeNull()
  })

  it('drops a draft whose brief sits exactly at the length cap', () => {
    const prepared = prepareTopicBatch(base)
    const batch = finalizeTopicBatch(prepared, {
      candidates: [
        { ...output.candidates[0]!, prompt: 'a'.repeat(TOPIC_PROMPT_MAX) },
        ...output.candidates.slice(1)
      ]
    })
    expect(batch?.candidates).toHaveLength(2)
    expect(batch?.candidates.map((candidate) => candidate.title)).toEqual([
      'An email about a late project',
      'A trip I almost took'
    ])
  })

  it('keeps a brief one character under the length cap', () => {
    const prepared = prepareTopicBatch(base)
    const batch = finalizeTopicBatch(prepared, {
      candidates: [
        { ...output.candidates[0]!, prompt: 'a'.repeat(TOPIC_PROMPT_MAX - 1) },
        ...output.candidates.slice(1)
      ]
    })
    expect(batch?.candidates).toHaveLength(3)
  })

  it('settles empty when every draft sits at a length cap', () => {
    const prepared = prepareTopicBatch(base)
    const batch = finalizeTopicBatch(prepared, {
      candidates: output.candidates.map((candidate, index) => ({
        ...candidate,
        prompt: String.fromCharCode(97 + index).repeat(TOPIC_PROMPT_MAX)
      }))
    })
    expect(batch).toBeNull()
  })

  it('drops briefs that duplicate a visible or already-used prompt', () => {
    const prepared = prepareTopicBatch({
      ...base,
      currentPrompts: ['Describe a morning at a busy market. Say what you bought and who you met.'],
      usedTopicPrompts: ['Write an email to a coworker explaining why the project is late.']
    })
    const batch = finalizeTopicBatch(prepared, output)
    expect(batch?.candidates).toHaveLength(1)
    expect(batch?.candidates[0]?.title).toBe('A trip I almost took')
  })

  it('never reuses a used or excluded topic key', () => {
    const prepared = prepareTopicBatch({
      ...base,
      request: {
        ...base.request,
        excludeCurrentKeys: ['candidate-1']
      }
    })
    const keys = ['used-1', 'candidate-1', 'candidate-2', 'used-2', 'candidate-3']
    const batch = finalizeTopicBatch(
      { ...prepared, newCandidateKey: () => keys.shift() ?? 'candidate-fallback' },
      output
    )
    expect(batch?.candidates.map((candidate) => candidate.key)).toEqual([
      'candidate-2',
      'candidate-3',
      'candidate-fallback'
    ])
  })

  it('uses a custom scenario label when the row is pinned to a custom scenario', () => {
    const prepared = prepareTopicBatch({
      ...base,
      request: {
        ...base.request,
        count: 1,
        scenarioLabel: '给邻居的便条'
      }
    })
    const one = finalizeTopicBatch(prepared, { candidates: output.candidates.slice(0, 1) })
    expect(one?.candidates[0]?.scenarioLabel).toBe('给邻居的便条')
    expect(one?.candidates[0]?.scenarioId).toBeUndefined()
  })

  it('lets the model name a preset scenario only when the row has no slot', () => {
    const prepared = prepareTopicBatch({
      ...base,
      request: { ...base.request, request: '写一封邮件，说明延期' }
    })
    const batch = finalizeTopicBatch(prepared, {
      candidates: [
        { ...output.candidates[0]!, scenarioId: 'email' },
        { ...output.candidates[1]!, scenarioId: 'story' }
      ]
    })
    expect(batch?.candidates[0]?.scenarioId).toBe('email')
    expect(batch?.candidates[1]?.scenarioId).toBeUndefined()
    expect(batch?.basis.refinement).toEqual({ kind: 'request', text: '写一封邮件，说明延期' })
  })

  it('tolerates a model that spells an absent optional scenario as null', () => {
    const prepared = prepareTopicBatch(base)
    const batch = finalizeTopicBatch(prepared, {
      candidates: [
        {
          ...output.candidates[0]!,
          scenarioId: null
        }
      ]
    })
    expect(batch?.candidates[0]?.starter.text).toContain('rain')
    expect(batch?.candidates[0]?.scenarioId).toBe('daily')
  })
})
