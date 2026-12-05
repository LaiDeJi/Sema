import { describe, expect, it } from 'vitest'
import { DocumentSchema } from './documents'
import {
  TOPIC_PROMPT_MAX,
  TOPIC_STARTER_MAX,
  TOPIC_TITLE_MAX,
  TOPIC_WHY_MAX,
  TopicBatchSchema,
  TopicCandidateSchema,
  TopicGenerateRequestSchema,
  TopicGenerationOutputSchema,
  TopicRunStateSchema,
  normalizeTopicText,
  planTopicSlots,
  replaceTopicCandidate,
  sameTopicRefinement,
  topicDraftHitLengthCap
} from './topics'

const candidate = {
  key: 'topic-1',
  title: 'A morning at the market',
  prompt: 'Describe a morning at a busy market. Mention what you bought and who you met.',
  scenarioId: 'daily' as const,
  focusCategory: '时态',
  whyL1: '用日常叙事和过去时，练你最近错得最多的部分。',
  starter: { text: 'I had just arrived when the rain started.', glossL1: '我刚到，雨就下起来了。' },
  targetWords: 100,
  unit: 'word' as const
}

describe('topic candidate contract', () => {
  it('carries the stable key, the level target, and the required example opening', () => {
    const parsed = TopicCandidateSchema.parse(candidate)
    expect(parsed.key).toBe('topic-1')
    expect(parsed.targetWords).toBe(100)
    expect(parsed.unit).toBe('word')
    expect(parsed.starter.glossL1).toContain('雨')
  })

  it('rejects a candidate without an example opening', () => {
    const withoutStarter: Record<string, unknown> = { ...candidate }
    delete withoutStarter['starter']
    expect(() => TopicCandidateSchema.parse(withoutStarter)).toThrow()
    expect(() =>
      TopicGenerationOutputSchema.parse({
        candidates: [
          {
            title: 'A morning at the market',
            prompt: 'Describe a morning at a busy market.',
            whyL1: '用日常叙事。',
            starter: null
          }
        ]
      })
    ).toThrow()
  })

  it('allows a custom scenario label instead of a preset id, never both', () => {
    const rest: Record<string, unknown> = { ...candidate }
    delete rest['scenarioId']
    expect(
      TopicCandidateSchema.parse({ ...rest, scenarioLabel: '给邻居的便条' }).scenarioLabel
    ).toBe('给邻居的便条')
    expect(() =>
      TopicCandidateSchema.parse({ ...candidate, scenarioLabel: '给邻居的便条' })
    ).toThrow()
  })

  it('keeps the target inside the settled 20-2000 range and rejects unknown units', () => {
    expect(() => TopicCandidateSchema.parse({ ...candidate, targetWords: 19 })).toThrow()
    expect(() => TopicCandidateSchema.parse({ ...candidate, unit: 'words' })).toThrow()
  })
})

describe('topic draft length guard', () => {
  const draft = {
    title: 'A morning at the market',
    prompt: 'Describe a morning at a busy market.',
    whyL1: '用日常叙事。',
    starter: {
      text: 'I had just arrived when the rain started.',
      glossL1: '我刚到，雨就下起来了。'
    }
  }

  it('accepts a draft comfortably under every cap', () => {
    expect(topicDraftHitLengthCap(draft)).toBe(false)
  })

  it('flags each model-authored field at its cap', () => {
    expect(topicDraftHitLengthCap({ ...draft, title: 'x'.repeat(TOPIC_TITLE_MAX) })).toBe(true)
    expect(topicDraftHitLengthCap({ ...draft, prompt: 'x'.repeat(TOPIC_PROMPT_MAX) })).toBe(true)
    expect(topicDraftHitLengthCap({ ...draft, whyL1: 'x'.repeat(TOPIC_WHY_MAX) })).toBe(true)
    expect(
      topicDraftHitLengthCap({
        ...draft,
        starter: { ...draft.starter, text: 'x'.repeat(TOPIC_STARTER_MAX) }
      })
    ).toBe(true)
    expect(
      topicDraftHitLengthCap({
        ...draft,
        starter: { ...draft.starter, glossL1: 'x'.repeat(TOPIC_STARTER_MAX) }
      })
    ).toBe(true)
  })

  it('accepts each field one character under its cap', () => {
    expect(topicDraftHitLengthCap({ ...draft, title: 'x'.repeat(TOPIC_TITLE_MAX - 1) })).toBe(false)
    expect(topicDraftHitLengthCap({ ...draft, prompt: 'x'.repeat(TOPIC_PROMPT_MAX - 1) })).toBe(
      false
    )
    expect(topicDraftHitLengthCap({ ...draft, whyL1: 'x'.repeat(TOPIC_WHY_MAX - 1) })).toBe(false)
    expect(
      topicDraftHitLengthCap({
        ...draft,
        starter: { ...draft.starter, text: 'x'.repeat(TOPIC_STARTER_MAX - 1) }
      })
    ).toBe(false)
    expect(
      topicDraftHitLengthCap({
        ...draft,
        starter: { ...draft.starter, glossL1: 'x'.repeat(TOPIC_STARTER_MAX - 1) }
      })
    ).toBe(false)
  })
})

describe('topic batch contract', () => {
  const basis = {
    level: { framework: 'cefr' as const, level: 'B1' },
    l1: 'zh-Hans' as const,
    targetLanguage: 'en' as const,
    targetWords: 100,
    unit: 'word' as const,
    scenarios: [
      { kind: 'preset' as const, id: 'daily' as const },
      { kind: 'custom' as const, text: '给邻居的便条' }
    ],
    topCategories: [{ category: '时态', count: 9 }],
    usedTopicCount: 4,
    refinement: null
  }

  it('accepts one to three candidates and keeps the returned order', () => {
    const batch = TopicBatchSchema.parse({
      id: 'batch-1',
      createdAt: '2026-11-22T08:00:00.000Z',
      basis,
      candidates: [candidate, { ...candidate, key: 'topic-2' }]
    })
    expect(batch.candidates.map((entry) => entry.key)).toEqual(['topic-1', 'topic-2'])
  })

  it('rejects an empty or padded batch and duplicate keys', () => {
    expect(() =>
      TopicBatchSchema.parse({
        id: 'batch-1',
        createdAt: '2026-11-22T08:00:00.000Z',
        basis,
        candidates: []
      })
    ).toThrow()
    expect(() =>
      TopicBatchSchema.parse({
        id: 'batch-1',
        createdAt: '2026-11-22T08:00:00.000Z',
        basis,
        candidates: [candidate, candidate]
      })
    ).toThrow()
    expect(() =>
      TopicBatchSchema.parse({
        id: 'batch-1',
        createdAt: '2026-11-22T08:00:00.000Z',
        basis,
        candidates: [candidate, candidate, candidate, candidate]
      })
    ).toThrow()
  })

  it('carries category names and counts only in the basis', () => {
    const batch = TopicBatchSchema.parse({
      id: 'batch-1',
      createdAt: '2026-11-22T08:00:00.000Z',
      basis,
      candidates: [candidate]
    })
    expect(batch.basis.topCategories).toEqual([{ category: '时态', count: 9 }])
  })
})

describe('topic generate request contract', () => {
  const base = {
    profileId: 'p1',
    count: 3 as const,
    excludeCurrentKeys: [] as string[],
    excludeTopicKeys: [] as string[]
  }

  it('accepts only a batch of one or three', () => {
    expect(TopicGenerateRequestSchema.parse({ ...base, count: 1 }).count).toBe(1)
    expect(() => TopicGenerateRequestSchema.parse({ ...base, count: 2 })).toThrow()
  })

  it('takes a scenario pin or free text, never both', () => {
    expect(TopicGenerateRequestSchema.parse({ ...base, scenarioId: 'travel' }).scenarioId).toBe(
      'travel'
    )
    expect(
      TopicGenerateRequestSchema.parse({ ...base, request: '写一封邮件，说明延期' }).request
    ).toContain('延期')
    expect(() =>
      TopicGenerateRequestSchema.parse({
        ...base,
        scenarioId: 'travel',
        request: '写一封邮件，说明延期'
      })
    ).toThrow()
  })

  it('carries a reroll-one focus and replacement row only with one candidate', () => {
    expect(
      TopicGenerateRequestSchema.parse({ ...base, count: 1, focusCategory: '时态' }).focusCategory
    ).toBe('时态')
    expect(
      TopicGenerateRequestSchema.parse({ ...base, count: 1, replaceIndex: 2 }).replaceIndex
    ).toBe(2)
    expect(() =>
      TopicGenerateRequestSchema.parse({ ...base, count: 3, focusCategory: '时态' })
    ).toThrow()
    expect(() => TopicGenerateRequestSchema.parse({ ...base, count: 3, replaceIndex: 1 })).toThrow()
  })

  it('keeps the renderer payload to ids, options, and current keys', () => {
    expect(() =>
      TopicGenerateRequestSchema.parse({
        ...base,
        profile: { l1: 'zh-Hans' },
        stats: { topCategories: [] }
      })
    ).toThrow()
    const parsed = TopicGenerateRequestSchema.parse({
      ...base,
      excludeCurrentKeys: ['topic-1', 'topic-2', 'topic-3']
    })
    expect(parsed.excludeCurrentKeys).toHaveLength(3)
  })
})

describe('topic run state', () => {
  it('settles with a batch or as an empty success', () => {
    const batch = TopicBatchSchema.parse({
      id: 'batch-1',
      createdAt: '2026-11-22T08:00:00.000Z',
      basis: {
        level: { framework: 'cefr', level: 'B1' },
        l1: 'zh-Hans',
        targetLanguage: 'en',
        targetWords: 100,
        unit: 'word',
        scenarios: [],
        topCategories: [],
        usedTopicCount: 0,
        refinement: null
      },
      candidates: [candidate]
    })
    const settled = TopicRunStateSchema.parse({
      runId: 'run-1',
      profileId: 'p1',
      status: 'settled',
      elapsedMs: 1200,
      slow: false,
      failure: null,
      batch
    })
    expect(settled.batch?.id).toBe('batch-1')
    expect(
      TopicRunStateSchema.parse({ ...settled, status: 'settled-empty', batch: null }).batch
    ).toBeNull()
  })
})

describe('topic surface helpers', () => {
  const batch = TopicBatchSchema.parse({
    id: 'batch-1',
    createdAt: '2026-11-22T08:00:00.000Z',
    basis: {
      level: { framework: 'cefr', level: 'B1' },
      l1: 'zh-Hans',
      targetLanguage: 'en',
      targetVariety: 'en-GB',
      targetWords: 100,
      unit: 'word',
      scenarios: [],
      topCategories: [],
      usedTopicCount: 0,
      refinement: null
    },
    candidates: [candidate, { ...candidate, key: 'topic-2' }]
  })

  it('replaces one row without changing the visible batch identity or basis', () => {
    const replacement = { ...candidate, key: 'topic-3', title: 'A different market' }
    const next = replaceTopicCandidate(batch, 0, replacement)
    expect(next.id).toBe(batch.id)
    expect(next.createdAt).toBe(batch.createdAt)
    expect(next.basis).toEqual(batch.basis)
    expect(next.candidates.map((entry) => entry.key)).toEqual(['topic-3', 'topic-2'])
    expect(replaceTopicCandidate(batch, 9, replacement)).toBe(batch)
  })

  it('compares refinements by kind and value', () => {
    expect(sameTopicRefinement(null, null)).toBe(true)
    expect(
      sameTopicRefinement(
        { kind: 'scenario', scenarioId: 'daily' },
        { kind: 'scenario', scenarioId: 'daily' }
      )
    ).toBe(true)
    expect(
      sameTopicRefinement(
        { kind: 'scenario', scenarioId: 'daily' },
        { kind: 'scenario', scenarioId: 'email' }
      )
    ).toBe(false)
    expect(
      sameTopicRefinement(
        { kind: 'request', text: 'one' },
        { kind: 'scenario', scenarioId: 'daily' }
      )
    ).toBe(false)
  })
})

describe('topic slot plan', () => {
  const scenarios = [
    { kind: 'preset' as const, id: 'daily' as const },
    { kind: 'preset' as const, id: 'email' as const },
    { kind: 'preset' as const, id: 'travel' as const }
  ]
  const topCategories = [
    { category: '时态', count: 9 },
    { category: '用词', count: 4 },
    { category: '冠词', count: 2 }
  ]

  it('spreads a default batch across three scenarios and the top categories in order', () => {
    const slots = planTopicSlots({
      count: 3,
      scenarios,
      topCategories
    })
    expect(slots.map((slot) => slot.scenario)).toEqual(scenarios)
    expect(slots.map((slot) => slot.focusCategory)).toEqual(['时态', '用词', '冠词'])
  })

  it('has no focus and no scenario when the journal or the profile is empty', () => {
    expect(planTopicSlots({ count: 3, scenarios: [], topCategories: [] })).toEqual([
      { scenario: null, focusCategory: null },
      { scenario: null, focusCategory: null },
      { scenario: null, focusCategory: null }
    ])
  })

  it('pins the same scenario and focus for a single-row reroll', () => {
    expect(
      planTopicSlots({
        count: 1,
        scenarios,
        topCategories,
        scenarioId: 'email',
        focusCategory: '用词'
      })
    ).toEqual([{ scenario: { kind: 'preset', id: 'email' }, focusCategory: '用词' }])
  })

  it('pins a custom scenario label for a single-row reroll', () => {
    expect(
      planTopicSlots({
        count: 1,
        scenarios,
        topCategories,
        scenarioLabel: '给邻居的便条'
      })
    ).toEqual([{ scenario: { kind: 'custom', text: '给邻居的便条' }, focusCategory: '时态' }])
  })

  it('lets a free-text refinement carry its own form instead of assigning scenarios', () => {
    const slots = planTopicSlots({
      count: 3,
      scenarios,
      topCategories,
      request: true
    })
    expect(slots.map((slot) => slot.scenario)).toEqual([null, null, null])
    expect(slots.map((slot) => slot.focusCategory)).toEqual(['时态', '用词', '冠词'])
  })
})

describe('topic freshness text', () => {
  it('normalizes width, case, and whitespace for duplicate checks', () => {
    expect(normalizeTopicText('  Ａ   Morning\tat the Market ')).toBe('a morning at the market')
  })
})

describe('practice document topic metadata', () => {
  it('keeps the stored topic block readable for used-key exclusion', () => {
    const document = DocumentSchema.parse({
      schemaVersion: 1,
      id: 'd1',
      meta: {
        title: 'A morning at the market',
        kind: 'practice',
        scenarioId: 'daily',
        targetWords: 100,
        unit: 'word',
        createdAt: '2026-11-21T08:00:00.000Z',
        updatedAt: '2026-11-21T08:10:00.000Z',
        topic: {
          key: 'topic-1',
          title: 'A morning at the market',
          prompt: 'Describe a morning at a busy market.',
          whyL1: '用过去时。',
          generatedAt: '2026-11-21T08:00:00.000Z'
        }
      },
      working: { type: 'doc', content: [{ type: 'paragraph' }] },
      versions: []
    })
    expect(document.meta.topic?.key).toBe('topic-1')
  })
})
