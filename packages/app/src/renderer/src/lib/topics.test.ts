import { describe, expect, it } from 'vitest'
import {
  TopicBatchSchema,
  TopicRunStateSchema,
  replaceTopicCandidate,
  type DocumentSummary,
  type TopicBatch,
  type TopicRunState
} from '@sema/shared'
import {
  candidateToTopicBlock,
  initialTopicSurfaceState,
  modelTextHandoff,
  rerollOneRequest,
  initialTopicRequest,
  startedTopicDocuments,
  topicBlockToCandidate,
  topicHandoff,
  topicSurfaceReducer,
  type TopicSurfaceState
} from './topics'

const candidates = [
  {
    key: 'candidate-1',
    title: 'A morning at the market',
    prompt: 'Describe a morning at a busy market.',
    scenarioId: 'daily' as const,
    focusCategory: '时态',
    whyL1: '日常叙事。',
    starter: {
      text: 'I had just arrived when the rain started.',
      glossL1: '我刚到，雨就下起来了。'
    },
    targetWords: 100,
    unit: 'word' as const
  },
  {
    key: 'candidate-2',
    title: 'An email about a late project',
    prompt: 'Write an email explaining why the project is late.',
    scenarioId: 'email' as const,
    focusCategory: '用词',
    whyL1: '工作邮件。',
    starter: {
      text: 'I am writing to let you know the schedule has slipped.',
      glossL1: '我写信是想告诉你进度推迟了。'
    },
    targetWords: 100,
    unit: 'word' as const
  },
  {
    key: 'candidate-3',
    title: 'A trip I almost took',
    prompt: 'Describe a trip you planned but did not take.',
    scenarioLabel: '旅行笔记',
    focusCategory: '冠词',
    whyL1: '旅行题材。',
    starter: {
      text: 'We had booked the tickets, but the plan fell apart.',
      glossL1: '我们订了票，但计划泡汤了。'
    },
    targetWords: 100,
    unit: 'word' as const
  }
]

function batch(id: string, keys = ['candidate-1', 'candidate-2', 'candidate-3']): TopicBatch {
  return TopicBatchSchema.parse({
    id,
    createdAt: '2026-11-22T08:00:00.000Z',
    basis: {
      level: { framework: 'cefr', level: 'B1' },
      l1: 'zh-Hans',
      targetLanguage: 'en',
      targetWords: 100,
      unit: 'word',
      scenarios: [],
      topCategories: [{ category: '时态', count: 9 }],
      usedTopicCount: 2,
      refinement: null
    },
    candidates: candidates.map((candidate, index) => ({ ...candidate, key: keys[index]! }))
  })
}

let runCounter = 0
function settled(
  batchValue: TopicBatch | null,
  surface: TopicRunState['surface'] = {
    batch: batchValue
  }
): TopicRunState {
  runCounter += 1
  return TopicRunStateSchema.parse({
    runId: `run-${runCounter}`,
    profileId: 'p1',
    status: batchValue ? 'settled' : 'settled-empty',
    elapsedMs: 900,
    slow: false,
    failure: null,
    batch: batchValue,
    surface
  })
}

function withBatch(value: TopicBatch): TopicSurfaceState {
  return { ...initialTopicSurfaceState, batch: value, run: settled(value) }
}

describe('topic surface reducer', () => {
  it('replaces the whole batch on a full reroll without keeping the old one', () => {
    const first = batch('batch-1')
    const second = batch('batch-2', ['candidate-4', 'candidate-5', 'candidate-6'])
    let state: TopicSurfaceState = withBatch(first)
    state = topicSurfaceReducer(state, { type: 'start', mode: 'reroll-all' })
    expect(state.batch?.id).toBe('batch-1')
    state = topicSurfaceReducer(state, {
      type: 'run',
      run: settled(second, { batch: second })
    })
    expect(state.batch?.id).toBe('batch-2')
  })

  it('replaces one row in place', () => {
    const first = batch('batch-1')
    const replacementSource = batch('batch-2', ['candidate-4', 'candidate-5', 'candidate-6'])
    const replacement = TopicBatchSchema.parse({
      ...replacementSource,
      candidates: [replacementSource.candidates[0]!]
    })
    const merged = replaceTopicCandidate(first, 1, replacement.candidates[0]!)
    let state = withBatch(first)
    state = topicSurfaceReducer(state, { type: 'start', mode: 'reroll-one' })
    state = topicSurfaceReducer(state, {
      type: 'run',
      run: settled(replacement, { batch: merged })
    })
    expect(state.batch?.candidates.map((candidate) => candidate.key)).toEqual([
      'candidate-1',
      'candidate-4',
      'candidate-3'
    ])
    expect(state.batch?.id).toBe('batch-1')
  })

  it('leaves the batch unchanged on cancel and records a refinement change', () => {
    const first = batch('batch-1')
    const second = batch('batch-2', ['candidate-4', 'candidate-5', 'candidate-6'])
    let state = withBatch(first)
    state = topicSurfaceReducer(state, { type: 'start', mode: 'reroll-all' })
    state = topicSurfaceReducer(state, {
      type: 'run',
      run: {
        ...settled(second),
        status: 'cancelled',
        batch: null,
        surface: { batch: first }
      }
    })
    expect(state.batch?.id).toBe('batch-1')
    expect(state.run?.status).toBe('cancelled')

    state = topicSurfaceReducer(state, {
      type: 'refinement',
      refinement: { kind: 'request', text: '写一封邮件，说明延期' }
    })
    expect(state.refinement).toEqual({ kind: 'request', text: '写一封邮件，说明延期' })
  })

  it('never promotes a lone reroll result into a whole batch', () => {
    const source = batch('batch-2', ['candidate-4', 'candidate-5', 'candidate-6'])
    const lone = TopicBatchSchema.parse({ ...source, candidates: [source.candidates[0]!] })
    let state = topicSurfaceReducer(initialTopicSurfaceState, {
      type: 'start',
      mode: 'reroll-one'
    })
    state = topicSurfaceReducer(state, {
      type: 'run',
      run: settled(lone, { batch: null })
    })
    expect(state.batch).toBeNull()
  })

  it('replaces the batch when the reroll answers a different brief', () => {
    const first = batch('batch-1')
    const secondBase = batch('batch-2')
    const second = TopicBatchSchema.parse({
      ...secondBase,
      basis: {
        ...secondBase.basis,
        refinement: { kind: 'request', text: '写一封邮件，说明延期' }
      }
    })
    let state = withBatch(first)
    state = topicSurfaceReducer(state, { type: 'start', mode: 'reroll-all' })
    state = topicSurfaceReducer(state, {
      type: 'run',
      run: settled(second, { batch: second })
    })
    expect(state.batch?.id).toBe('batch-2')
  })

  it('keeps the current batch on a 0-topic settle', () => {
    const first = batch('batch-1')
    let state = withBatch(first)
    state = topicSurfaceReducer(state, { type: 'start', mode: 'reroll-all' })
    state = topicSurfaceReducer(state, {
      type: 'run',
      run: settled(null, { batch: first })
    })
    expect(state.batch?.id).toBe('batch-1')
    expect(state.run?.status).toBe('settled-empty')
  })

  it('applies a terminal run once, not again from a late response', () => {
    const first = batch('batch-1')
    const second = batch('batch-2')
    let state = withBatch(first)
    state = topicSurfaceReducer(state, { type: 'start', mode: 'reroll-all' })
    const run = settled(second, { batch: second })
    state = topicSurfaceReducer(state, { type: 'run', run })
    const after = topicSurfaceReducer(state, { type: 'run', run })
    expect(after).toBe(state)
  })
})

describe('topic restore', () => {
  it('hydrates a saved batch without an auto-start run', () => {
    const first = batch('batch-1')
    const restored = topicSurfaceReducer(
      { ...initialTopicSurfaceState, loading: true },
      { type: 'restore', batch: first, run: null }
    )
    expect(restored.batch?.id).toBe('batch-1')
    expect(restored.run).toBeNull()
    expect(restored.refinement).toBeNull()
    expect(restored.loading).toBe(false)
  })

  it('restores a session-only warning with the saved batch', () => {
    const first = batch('batch-1')
    const restored = topicSurfaceReducer(initialTopicSurfaceState, {
      type: 'restore',
      batch: first,
      cacheSaved: false,
      run: null
    })
    expect(restored.batch?.id).toBe('batch-1')
    expect(restored.cacheSaved).toBe(false)
  })

  it('keeps an empty profile idle after loading', () => {
    const restored = topicSurfaceReducer(
      { ...initialTopicSurfaceState, loading: true },
      { type: 'restore', batch: null, run: null }
    )
    expect(restored.batch).toBeNull()
    expect(restored.loading).toBe(false)
  })

  it('rehydrates a running run and keeps its mode and refinement', () => {
    const running = settled(batch('batch-1'))
    const runningState = TopicRunStateSchema.parse({ ...running, status: 'running', batch: null })
    const refinement = { kind: 'request' as const, text: '写一封邮件，说明延期' }
    const restored = topicSurfaceReducer(
      { ...initialTopicSurfaceState, loading: true },
      {
        type: 'restore',
        batch: null,
        run: runningState,
        mode: 'reroll-one',
        refinement
      }
    )
    expect(restored.run?.status).toBe('running')
    expect(restored.mode).toBe('reroll-one')
    expect(restored.refinement).toEqual(refinement)
  })

  it('rehydrates a terminal run without treating it as a fresh settle', () => {
    const terminal = settled(batch('batch-2'))
    const restored = topicSurfaceReducer(initialTopicSurfaceState, {
      type: 'restore',
      batch: terminal.batch,
      cacheSaved: terminal.cacheSaved ?? true,
      run: terminal
    })
    expect(restored.run?.status).toBe('settled')
    expect(restored.batch?.id).toBe('batch-2')
    expect(restored.mode).toBe('initial')
  })
})

describe('topic requests', () => {
  const first = batch('batch-1')

  it('sends a fresh three-topic request with only ids, options, and current keys', () => {
    const request = initialTopicRequest('p1', null, null)
    expect(request).toEqual({
      profileId: 'p1',
      count: 3,
      excludeCurrentKeys: [],
      excludeTopicKeys: []
    })
    expect('profile' in request).toBe(false)
    expect('topCategories' in request).toBe(false)
  })

  it('sends the applied refinement on 重新生成 and every visible key as an exclusion', () => {
    const request = initialTopicRequest('p1', { kind: 'scenario', scenarioId: 'email' }, first)
    expect(request.count).toBe(3)
    expect(request.scenarioId).toBe('email')
    expect(request.request).toBeUndefined()
    expect(request.excludeCurrentKeys).toEqual(['candidate-1', 'candidate-2', 'candidate-3'])
    expect(request.excludeTopicKeys).toEqual([])
  })

  it('keeps the row scenario and focus for 换掉', () => {
    const request = rerollOneRequest('p1', { kind: 'request', text: '关于我养的猫' }, first, 1)
    expect(request.count).toBe(1)
    expect(request.replaceIndex).toBe(1)
    expect(request.scenarioId).toBe('email')
    expect(request.focusCategory).toBe('用词')
    expect(request.request).toBeUndefined()
  })

  it('pins a custom scenario label for a custom row', () => {
    const request = rerollOneRequest('p1', null, first, 2)
    expect(request.count).toBe(1)
    expect(request.replaceIndex).toBe(2)
    expect(request.scenarioLabel).toBe('旅行笔记')
    expect(request.focusCategory).toBe('冠词')
  })

  it('falls back to the free-text brief only when the row has no scenario at all', () => {
    const general = TopicBatchSchema.parse({
      ...first,
      candidates: [{ ...first.candidates[0]!, scenarioId: undefined }]
    })
    const request = rerollOneRequest('p1', { kind: 'request', text: '关于我养的猫' }, general, 0)
    expect(request.scenarioId).toBeUndefined()
    expect(request.request).toBe('关于我养的猫')
    expect(request.focusCategory).toBe('时态')
  })
})

describe('topic handoff', () => {
  it('builds the App-level pending handoff and the panel prefill with the topic block', () => {
    const candidate = batch('batch-1').candidates[2]!
    expect(topicHandoff(candidate, '2026-11-22T08:00:00.000Z')).toEqual({
      candidate,
      prefill: {
        title: 'A trip I almost took',
        targetWords: 100,
        topic: { candidate, generatedAt: '2026-11-22T08:00:00.000Z' }
      },
      generatedAt: '2026-11-22T08:00:00.000Z'
    })
  })

  it('carries the preset scenario into the panel and marks a started document', () => {
    const candidate = batch('batch-1').candidates[0]!
    const handoff = topicHandoff(candidate, '2026-11-22T08:00:00.000Z', 'doc-1')

    expect(handoff.prefill.scenarioId).toBe('daily')
    expect(handoff.existingDocumentId).toBe('doc-1')
    expect(handoff.prefill.topic?.candidate.key).toBe('candidate-1')
  })

  it('builds a draft-less model-text handoff from the same candidate', () => {
    const candidate = batch('batch-1').candidates[0]!
    const handoff = modelTextHandoff(candidate, '2026-11-22T08:00:00.000Z')
    expect(handoff.documentId).toBeUndefined()
    expect(handoff.topic.key).toBe(candidate.key)
    expect(handoff.topic.prompt).toBe(candidate.prompt)
    expect(handoff.targetWords).toBe(candidate.targetWords)
    // And back: the block rebuilds a candidate for the `用这篇` prefill.
    const rebuilt = topicBlockToCandidate(handoff.topic, handoff.targetWords, candidate.unit)
    expect(rebuilt.key).toBe(candidate.key)
    expect(rebuilt.starter).toEqual(candidate.starter)
    expect(candidateToTopicBlock(candidate, '2026-11-22T08:00:00.000Z')).toEqual(handoff.topic)
  })

  it('marks a started model-text handoff with its document', () => {
    const candidate = batch('batch-1').candidates[0]!
    expect(modelTextHandoff(candidate, '2026-11-22T08:00:00.000Z', 'doc-9').documentId).toBe(
      'doc-9'
    )
  })
})

describe('started topics', () => {
  function summary(
    id: string,
    kind: 'free' | 'practice',
    wordCount: number,
    topicKey?: string
  ): DocumentSummary {
    return {
      id,
      wordCount,
      hasVersions: false,
      meta: {
        title: id,
        kind,
        targetWords: 100,
        unit: 'word',
        ...(topicKey
          ? {
              topic: {
                key: topicKey,
                title: id,
                prompt: `Prompt ${id}`,
                whyL1: '为什么',
                generatedAt: '2026-11-22T08:00:00.000Z'
              }
            }
          : {}),
        createdAt: '2026-11-22T08:00:00.000Z',
        updatedAt: '2026-11-22T08:00:00.000Z'
      }
    }
  }

  it('maps one practice document per topic key and carries its live word count', () => {
    const first = summary('doc-1', 'practice', 37, 'topic-1')
    const older = summary('doc-0', 'practice', 12, 'topic-1')
    const index = startedTopicDocuments([
      first,
      older,
      summary('doc-free', 'free', 90, 'topic-1'),
      summary('doc-practice', 'practice', 5)
    ])

    expect(index.get('topic-1')).toEqual(first)
    expect(index.get('topic-1')?.wordCount).toBe(37)
    expect(index.size).toBe(1)
  })
})
