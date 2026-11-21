import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  drillCounts,
  type DrillAttempt,
  type DrillGenerationState,
  type DrillLength,
  type DrillSession,
  type JournalEvent,
  type JournalIssueEvent,
  type ProfileSettings
} from '@sema/shared'
import type { LogRecord } from '../logging/log-writer'
import type { DrillProvider, DrillStreamInput } from './provider'
import { createDrillStore } from './drill-store'
import { normalizeSentenceKey } from './set-builder'
import { createDrillService, type DrillCallContext } from './drill-service'

const tempDirs: string[] = []
const now = new Date('2026-11-20T12:00:00.000Z')

const profile: ProfileSettings = {
  schemaVersion: 1,
  id: 'p1',
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: []
}

const sentence = 'Yesterday I go to a coffee shop.'
const second = 'The barista ask me a question.'
const third = 'I look forward to see you.'

function issue(overrides: Partial<JournalIssueEvent> & { id: string }): JournalIssueEvent {
  const base: Omit<JournalIssueEvent, 'id'> & { id?: string } = {
    v: 1,
    kind: 'issue',
    profileId: 'p1',
    documentId: 'doc1',
    documentVersionId: 'v1',
    documentTitle: 'A Late Latte',
    documentKind: 'free',
    filedAt: '2026-11-10T04:00:00.000Z',
    source: 'feedback',
    sentence: sentence,
    sentenceStart: 0,
    sentenceEnd: sentence.length,
    targetStart: 12,
    targetEnd: 14,
    issue: {
      id: `i-${overrides.id}`,
      quote: 'go',
      start: 12,
      end: 14,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
  }
  return {
    ...base,
    ...overrides,
    id: overrides.id,
    issue: { ...base.issue, ...overrides.issue }
  }
}

const event1 = issue({ id: 'e1', filedAt: '2026-11-18T04:00:00.000Z' })
const event2 = issue({
  id: 'e2',
  filedAt: '2026-11-17T04:00:00.000Z',
  sentence: second,
  sentenceEnd: second.length,
  targetStart: 13,
  targetEnd: 16,
  issue: {
    id: 'i-e2',
    quote: 'ask',
    start: 13,
    end: 16,
    category: '时态',
    suggestedFix: 'asked',
    explanationL1: '整段在讲昨天。'
  }
})
const event3 = issue({
  id: 'e3',
  filedAt: '2026-11-16T04:00:00.000Z',
  sentence: third,
  sentenceEnd: third.length,
  targetStart: 20,
  targetEnd: 25,
  issue: {
    id: 'i-e3',
    quote: 'see',
    start: 20,
    end: 25,
    category: '介词',
    suggestedFix: 'seeing',
    explanationL1: 'look forward to 后面用动名词。'
  }
})

interface HarnessOptions {
  events?: JournalEvent[]
  sessions?: DrillSession[]
  provider?: DrillProvider
}

function fakeProvider(): {
  provider: DrillProvider
  generateCalls: DrillStreamInput[]
  judgeCalls: DrillStreamInput[]
  generation: unknown[]
  judgements: unknown[]
} {
  const generateCalls: DrillStreamInput[] = []
  const judgeCalls: DrillStreamInput[] = []
  const generation: unknown[] = []
  const judgements: unknown[] = []
  return {
    generateCalls,
    judgeCalls,
    generation,
    judgements,
    provider: {
      generate(input) {
        generateCalls.push(input)
        const next = generation.shift()
        if (next instanceof Error) return Promise.reject(next)
        return Promise.resolve(
          (next as { exercises: { sourceEventId: string; instructionL1: string }[] }) ?? {
            exercises: []
          }
        )
      },
      judge(input) {
        judgeCalls.push(input)
        const next = judgements.shift()
        if (next instanceof Error) return Promise.reject(next)
        return Promise.resolve(
          (next as { verdict: 'solved'; noteL1: string }) ?? {
            verdict: 'solved',
            noteL1: '改对了。'
          }
        )
      }
    }
  }
}

async function harness(options: HarnessOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sema-drill-service-'))
  tempDirs.push(dir)
  const profilesDir = join(dir, 'profiles')
  const store = createDrillStore(profilesDir, { onWarning: () => {} })
  for (const session of options.sessions ?? []) await store.save(session)

  const fake = fakeProvider()
  const provider = options.provider ?? fake.provider
  const states: DrillGenerationState[] = []
  const logs: LogRecord[] = []
  let idIndex = 0
  const waiters: Array<{
    predicate: (state: DrillGenerationState) => boolean
    resolve: (state: DrillGenerationState) => void
  }> = []

  const context: DrillCallContext = {
    profile,
    provider,
    modelId: 'deepseek-chat',
    apiKey: 'sk-test',
    connectionId: 'c1',
    endpointHost: 'api.example.com',
    baseUrl: 'https://api.example.com/v1'
  }

  const service = createDrillService({
    journal: {
      read: () => Promise.resolve({ events: options.events ?? [event1, event2, event3] })
    },
    drills: store,
    loadContext: () => Promise.resolve(context),
    log: (record) => {
      logs.push(record)
      return Promise.resolve()
    },
    applyVerification: async () => {},
    onGenerationChanged: (state) => {
      states.push(state)
      for (const waiter of [...waiters]) {
        if (!waiter.predicate(state)) continue
        waiters.splice(waiters.indexOf(waiter), 1)
        waiter.resolve(state)
      }
    },
    now: () => now,
    newId: () => `s${++idIndex}`,
    timers: {
      now: () => now.getTime(),
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
    }
  })

  function waitFor(
    predicate: (state: DrillGenerationState) => boolean
  ): Promise<DrillGenerationState> {
    const existing = [...states].reverse().find((state) => predicate(state))
    if (existing) return Promise.resolve(existing)
    return new Promise((resolve) => waiters.push({ predicate, resolve }))
  }

  return { dir, profilesDir, store, service, states, logs, fake, waitFor, context }
}

function attempt(overrides: Partial<DrillAttempt> = {}): DrillAttempt {
  return {
    sourceEventId: 'e1',
    category: '时态',
    sentence,
    targetStart: 12,
    targetEnd: 14,
    instructionL1: '只改下划线那一处。',
    filedAt: '2026-11-18T04:00:00.000Z',
    documentTitle: 'A Late Latte',
    answer: 'Yesterday I went to a coffee shop.',
    status: 'judged',
    verdict: 'solved',
    noteL1: '改对了。',
    hintUsed: false,
    suggestedFix: 'went',
    explanationL1: '上周末用过去时。',
    answeredAt: '2026-11-18T04:01:00.000Z',
    ...overrides
  }
}

function session(overrides: Partial<DrillSession> = {}): DrillSession {
  const attempts = overrides.attempts ?? [attempt()]
  return {
    schemaVersion: 1,
    id: 'old',
    profileId: 'p1',
    scope: { mode: 'all' },
    chosenLength: 6,
    actualLength: attempts.length,
    endedEarly: false,
    startedAt: '2026-11-10T04:00:00.000Z',
    endedAt: '2026-11-10T04:05:00.000Z',
    sourceEventIds: attempts.map((entry) => entry.sourceEventId),
    counts: drillCounts(attempts),
    attempts,
    ...overrides
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('preview', () => {
  it('reports the count, dedupe result, exclusions, cap, categories, and history count', async () => {
    const { service, store } = await harness({
      events: [
        event1,
        event2,
        event3,
        {
          v: 1,
          id: 'x1',
          kind: 'exclusion',
          profileId: 'p1',
          documentId: 'doc1',
          filedAt: '2026-11-19T04:00:00.000Z',
          source: 'feedback',
          targetEventId: 'e3',
          action: 'exclude',
          outcome: 'agreed',
          at: '2026-11-19T04:00:00.000Z'
        }
      ]
    })
    await store.save(session({ id: 'previous' }))

    const preview = await service.preview({
      profileId: 'p1',
      scope: { mode: 'all' },
      length: 6
    })
    expect(preview).toMatchObject({
      eligible: 2,
      excluded: 1,
      journalTotal: 2,
      roundLength: 2,
      practiceCount: 1
    })
    expect(preview.categories.map((row) => row.category)).toEqual(['时态'])
    expect(preview.scope).toEqual({ mode: 'all' })
    expect(preview.chosenLength).toBe(6)
  })

  it('is a strict category filter for 自己挑', async () => {
    const { service } = await harness()
    const preview = await service.preview({
      profileId: 'p1',
      scope: { mode: 'pick', category: '介词' },
      length: 12
    })
    expect(preview.eligible).toBe(1)
    expect(preview.roundLength).toBe(1)
  })
})

describe('generation', () => {
  it('publishes 已准备 n / N and builds one exercise per selected event', async () => {
    const { service, waitFor, fake, store, states } = await harness()
    fake.generation.push({
      exercises: [
        { sourceEventId: 'e2', instructionL1: '这一处时态不对。' },
        { sourceEventId: 'e1', instructionL1: '这一处时态不对。' },
        { sourceEventId: 'e3', instructionL1: '这一处介词用法不对。' }
      ]
    })
    fake.provider.generate = (input) => {
      fake.generateCalls.push(input)
      input.onPartial({
        exercises: [{ sourceEventId: 'e1', instructionL1: '这一处时态不对。' }]
      })
      input.onBytes()
      return Promise.resolve(
        fake.generation.shift() as { exercises: { sourceEventId: string; instructionL1: string }[] }
      )
    }

    const started = await service.start({ profileId: 'p1', scope: { mode: 'all' }, length: 6 })
    expect(started.status).toBe('running')
    expect(started.total).toBe(3)

    const ready = await waitFor((state) => state.status === 'ready')
    expect(ready.prepared).toBe(3)
    expect(ready.exercises.map((entry) => entry.sourceEventId)).toEqual(['e1', 'e2', 'e3'])
    expect(ready.exercises[0]?.instructionL1).toBe('这一处时态不对。')
    expect(ready.sessionId).not.toBeNull()
    expect(states.some((state) => state.status === 'running' && state.prepared === 1)).toBe(true)
    expect(fake.generateCalls[0]?.prompt).toContain('e1')
    expect(fake.generateCalls[0]?.prompt).toContain('e3')
    expect(await store.list('p1')).toEqual([])
  })

  it('fails as invalid and leaves no round when an instruction is missing', async () => {
    const { service, waitFor, fake } = await harness()
    fake.generation.push({ exercises: [{ sourceEventId: 'e1', instructionL1: '只改时态。' }] })

    await service.start({ profileId: 'p1', scope: { mode: 'all' }, length: 6 })
    const failed = await waitFor((state) => state.status === 'failed')
    expect(failed.failure?.kind).toBe('invalid')
    expect(failed.sessionId).toBeNull()
    expect(failed.exercises).toEqual([])
  })

  it('rejects an instruction that names the stored fix', async () => {
    const { service, waitFor, fake } = await harness()
    fake.generation.push({
      exercises: [
        { sourceEventId: 'e1', instructionL1: '把 go 改成 went。' },
        { sourceEventId: 'e2', instructionL1: '这一处时态不对。' },
        { sourceEventId: 'e3', instructionL1: '这一处介词不对。' }
      ]
    })
    await service.start({ profileId: 'p1', scope: { mode: 'all' }, length: 6 })
    const failed = await waitFor((state) => state.status === 'failed')
    expect(failed.failure?.kind).toBe('invalid')
  })

  it('settles empty, not failed, when the model returns no exercises', async () => {
    const { service, waitFor, fake } = await harness()
    fake.generation.push({ exercises: [] })
    await service.start({ profileId: 'p1', scope: { mode: 'all' }, length: 6 })
    const empty = await waitFor((state) => state.status === 'empty')
    expect(empty.sessionId).toBeNull()
  })

  it('maps a provider failure and leaves no record', async () => {
    const { service, waitFor, fake, store, logs } = await harness()
    fake.generation.push(new TypeError('fetch failed'))
    await service.start({ profileId: 'p1', scope: { mode: 'all' }, length: 6 })
    const failed = await waitFor((state) => state.status === 'failed')
    expect(failed.failure?.kind).toBe('network')
    expect(await store.list('p1')).toEqual([])
    expect(logs.at(-1)?.failureKind).toBe('network')
    expect(logs.at(-1)?.surface).toBe('drills')
  })

  it('cancels the only generation exit and writes nothing', async () => {
    const { service, fake, store, waitFor } = await harness()
    fake.provider.generate = (input) =>
      new Promise((_resolve, reject) => {
        fake.generateCalls.push(input)
        input.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      })
    const started = await service.start({ profileId: 'p1', scope: { mode: 'all' }, length: 6 })
    const cancelled = await service.cancel({ profileId: 'p1', runId: started.runId })
    expect(cancelled.status).toBe('cancelled')
    expect(await store.list('p1')).toEqual([])
    expect(await waitFor((state) => state.status === 'cancelled')).toBeTruthy()
  })

  it('prefers a sentence with no earlier attempt from the stored records', async () => {
    const { service, waitFor, fake } = await harness({
      sessions: [
        session({
          id: 'older',
          scope: { mode: 'all' },
          attempts: [attempt({ sourceEventId: 'e1', sentence })],
          actualLength: 1,
          sourceEventIds: ['e1']
        })
      ]
    })
    fake.generation.push({
      exercises: [
        { sourceEventId: 'e2', instructionL1: '这一处时态不对。' },
        { sourceEventId: 'e3', instructionL1: '这一处介词不对。' },
        { sourceEventId: 'e1', instructionL1: '这一处时态不对。' }
      ]
    })
    await service.start({ profileId: 'p1', scope: { mode: 'all' }, length: 3 })
    const ready = await waitFor((state) => state.status === 'ready')
    expect(ready.exercises[0]?.sourceEventId).toBe('e2')
    expect(normalizeSentenceKey(sentence)).toBeTruthy()
  })
})

describe('judging', () => {
  async function readyRound(current: Awaited<ReturnType<typeof harness>>, length: DrillLength = 6) {
    current.fake.generation.push({
      exercises: [
        { sourceEventId: 'e1', instructionL1: '这一处的时态要一致。' },
        { sourceEventId: 'e2', instructionL1: '这一处的时态要一致。' },
        { sourceEventId: 'e3', instructionL1: '这一处的介词搭配要看一下。' }
      ]
    })
    await current.service.start({ profileId: 'p1', scope: { mode: 'all' }, length })
    return current.waitFor((state) => state.status === 'ready')
  }

  it('never sends the unchanged sentence', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    const result = await current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: `  ${sentence}  `,
      hintUsed: false,
      runId: 'j1'
    })
    expect(result.status).toBe('unchanged')
    expect(current.fake.judgeCalls).toHaveLength(0)
    expect(await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })).toEqual({
      session: null,
      recorded: 0
    })
  })

  it('records a verdict, the L1 note, the final answer, and hint use', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    current.fake.judgements.push({ verdict: 'partial', noteL1: '意思还在，时态还差一点。' })

    const result = await current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: 'Yesterday I goed to a coffee shop.',
      hintUsed: true,
      runId: 'j1'
    })
    expect(result.status).toBe('judged')
    expect(result.judgement).toEqual({ verdict: 'partial', noteL1: '意思还在，时态还差一点。' })
    expect(current.fake.judgeCalls[0]?.prompt).toContain('Yesterday I goed to a coffee shop.')

    const finished = await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })
    expect(finished.recorded).toBe(1)
    const recorded = finished.session!.attempts[0]!
    expect(recorded).toMatchObject({
      sourceEventId: 'e1',
      answer: 'Yesterday I goed to a coffee shop.',
      status: 'judged',
      verdict: 'partial',
      noteL1: '意思还在，时态还差一点。',
      hintUsed: true,
      suggestedFix: 'went',
      sentence,
      instructionL1: '这一处的时态要一致。'
    })
  })

  it('keeps the last judgment per exercise when retrying after 还差一点', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    current.fake.judgements.push(
      { verdict: 'partial', noteL1: '再改一点。' },
      { verdict: 'solved', noteL1: '现在对了。' }
    )
    const base = {
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      hintUsed: false
    }
    await current.service.judge({
      ...base,
      answer: 'Yesterday I goed to a coffee shop.',
      runId: 'j1'
    })
    await current.service.judge({
      ...base,
      answer: 'Yesterday I went to a coffee shop.',
      runId: 'j2'
    })

    const finished = await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })
    expect(finished.session!.attempts).toHaveLength(1)
    expect(finished.session!.attempts[0]?.verdict).toBe('solved')
    expect(finished.session!.counts).toMatchObject({ solved: 1, partial: 0, recorded: 1 })
  })

  it('keeps the answer after a failed call, records nothing, and allows a retry', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    current.fake.judgements.push(new TypeError('fetch failed'))
    const base = {
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false
    }
    const failed = await current.service.judge({ ...base, runId: 'j1' })
    expect(failed.status).toBe('failed')
    expect(failed.failure?.kind).toBe('network')
    expect(await current.store.list('p1')).toEqual([])

    current.fake.judgements.push({ verdict: 'solved', noteL1: '改对了。' })
    const retried = await current.service.judge({ ...base, runId: 'j2' })
    expect(retried.status).toBe('judged')
    const finished = await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })
    expect(finished.recorded).toBe(1)
    expect(finished.session!.attempts[0]?.answer).toBe('Yesterday I went to a coffee shop.')
  })

  it('cancels a pending judging call without recording an attempt', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    let started!: () => void
    const called = new Promise<void>((resolve) => {
      started = resolve
    })
    current.fake.provider.judge = (input) =>
      new Promise((_resolve, reject) => {
        current.fake.judgeCalls.push(input)
        started()
        input.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      })
    const pending = current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j1'
    })
    await called
    await current.service.cancelJudge({ profileId: 'p1', runId: 'j1' })
    const result = await pending
    expect(result.status).toBe('cancelled')
    expect(await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })).toEqual({
      session: null,
      recorded: 0
    })
  })

  it('records a skip as a status, never as a verdict, with the reference kept', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    const skipped = await current.service.skip({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: sentence,
      hintUsed: true
    })
    expect(skipped.status).toBe('skipped')
    expect(skipped.verdict).toBeNull()
    expect(skipped.noteL1).toBeNull()
    expect(skipped.suggestedFix).toBe('went')
    expect(skipped.explanationL1).toContain('过去时')

    const finished = await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })
    expect(finished.session!.counts).toMatchObject({ skipped: 1, recorded: 1, hinted: 1 })
  })

  it('keeps hint use once the explanation was opened, across a retry', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    current.fake.judgements.push(
      { verdict: 'partial', noteL1: '再改一点。' },
      { verdict: 'solved', noteL1: '现在对了。' }
    )
    const base = {
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1'
    }
    await current.service.judge({
      ...base,
      answer: 'Yesterday I goed to a coffee shop.',
      hintUsed: true,
      runId: 'j1'
    })
    await current.service.judge({
      ...base,
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j2'
    })
    const finished = await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })
    expect(finished.session!.attempts[0]?.hintUsed).toBe(true)
    expect(finished.session!.counts.hinted).toBe(1)
  })
})

describe('finish and history', () => {
  async function readyRound(current: Awaited<ReturnType<typeof harness>>) {
    current.fake.generation.push({
      exercises: [
        { sourceEventId: 'e1', instructionL1: '这一处的时态要一致。' },
        { sourceEventId: 'e2', instructionL1: '这一处的时态要一致。' },
        { sourceEventId: 'e3', instructionL1: '这一处的介词搭配要看一下。' }
      ]
    })
    await current.service.start({ profileId: 'p1', scope: { mode: 'weak-first' }, length: 12 })
    return current.waitFor((state) => state.status === 'ready')
  }

  it('writes one atomic record with the round shape and keeps documents and the journal untouched', async () => {
    const current = await harness()
    const profileDir = join(current.profilesDir, 'p1')
    await mkdir(join(profileDir, 'documents'), { recursive: true })
    await mkdir(join(profileDir, 'journal'), { recursive: true })
    await writeFile(join(profileDir, 'documents', 'doc1.json'), '{"unchanged":true}\n')
    await writeFile(join(profileDir, 'journal', 'events.jsonl'), '{"unchanged":true}\n')

    const ready = await readyRound(current)
    await current.service.judge({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: 'Yesterday I went to a coffee shop.',
      hintUsed: false,
      runId: 'j1'
    })
    await current.service.skip({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e2',
      answer: second,
      hintUsed: false
    })

    const finished = await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })
    expect(finished.recorded).toBe(2)
    expect(finished.session).toMatchObject({
      schemaVersion: 1,
      profileId: 'p1',
      scope: { mode: 'weak-first' },
      chosenLength: 12,
      actualLength: 3,
      endedEarly: true,
      sourceEventIds: ['e1', 'e2', 'e3'],
      counts: { solved: 1, partial: 0, offTarget: 0, skipped: 1, hinted: 0, recorded: 2 }
    })

    const record = await current.store.get('p1', ready.sessionId!)
    expect(record.attempts.map((entry) => entry.sourceEventId)).toEqual(['e1', 'e2'])
    expect(record.attempts[0]?.sentence).toBe(sentence)
    expect(record.startedAt).toBe(now.toISOString())
    expect(record.endedAt).toBe(now.toISOString())

    expect(await readFile(join(profileDir, 'documents', 'doc1.json'), 'utf8')).toBe(
      '{"unchanged":true}\n'
    )
    expect(await readFile(join(profileDir, 'journal', 'events.jsonl'), 'utf8')).toBe(
      '{"unchanged":true}\n'
    )
  })

  it('saves nothing when no exercise was judged or skipped', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    expect(await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })).toEqual({
      session: null,
      recorded: 0
    })
    expect(await current.store.list('p1')).toEqual([])
  })

  it('abandons an unrecorded round without writing a file', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    await current.service.abandon({ profileId: 'p1', sessionId: ready.sessionId! })
    expect(await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })).toEqual({
      session: null,
      recorded: 0
    })
    expect(await current.store.list('p1')).toEqual([])
  })

  it('is idempotent: finishing twice returns the saved record', async () => {
    const current = await harness()
    const ready = await readyRound(current)
    await current.service.skip({
      profileId: 'p1',
      sessionId: ready.sessionId!,
      sourceEventId: 'e1',
      answer: sentence,
      hintUsed: false
    })
    const first = await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })
    const second = await current.service.finish({ profileId: 'p1', sessionId: ready.sessionId! })
    expect(second).toEqual(first)
    expect(await current.store.list('p1')).toHaveLength(1)
  })

  it('lists finished rounds newest first with their counts', async () => {
    const current = await harness({
      sessions: [
        session({ id: 'older', startedAt: '2026-11-10T04:00:00.000Z' }),
        session({
          id: 'newer',
          startedAt: '2026-11-18T04:00:00.000Z',
          endedAt: '2026-11-18T04:05:00.000Z'
        })
      ]
    })
    const history = await current.service.history('p1')
    expect(history.total).toBe(2)
    expect(history.sessions.map((entry) => entry.id)).toEqual(['newer', 'older'])
    expect(history.sessions[0]?.counts.recorded).toBe(1)
  })
})
