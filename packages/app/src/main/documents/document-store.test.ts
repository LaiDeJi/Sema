import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  DocumentCreateDraft,
  DocumentFromTopicDraft,
  ProfileSettings,
  TopicCandidate
} from '@sema/shared'
import { extractTextFromTipTap } from '@sema/shared'
import { createDocumentStore } from './document-store'

const tempDirs: string[] = []

interface FixtureOptions {
  ids?: string[]
  versionIds?: string[]
  now?: string[]
}

async function storeAtTemp({
  ids = ['d1', 'd2'],
  versionIds = ['v1', 'v2', 'v3'],
  now = []
}: FixtureOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sema-documents-'))
  tempDirs.push(dir)
  const profilesDir = join(dir, 'profiles')
  let idIndex = 0
  let versionIndex = 0
  let nowIndex = 0
  return {
    dir,
    profilesDir,
    store: createDocumentStore(profilesDir, {
      newId: () => ids[idIndex++] ?? `d${idIndex}`,
      newVersionId: () => versionIds[versionIndex++] ?? `v${versionIndex}`,
      now: () => now[nowIndex++] ?? '2026-11-21T08:00:00.000Z'
    })
  }
}

async function writeProfile(
  profilesDir: string,
  id: string,
  targetLanguage: ProfileSettings['targetLanguage'] = 'en'
): Promise<ProfileSettings> {
  const profile: ProfileSettings = {
    schemaVersion: 1,
    id,
    name: '林',
    l1: targetLanguage === 'zh-Hans' ? 'en' : 'zh-Hans',
    targetLanguage,
    uiLanguage: 'zh-Hans',
    level:
      targetLanguage === 'zh-Hans'
        ? { framework: 'hsk', level: '5' }
        : { framework: 'cefr', level: 'B1' },
    scenarios: [{ kind: 'preset', id: 'daily' }]
  }
  const dir = join(profilesDir, id)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'settings.json'), `${JSON.stringify(profile, null, 2)}\n`, 'utf8')
  return profile
}

const freeDraft: DocumentCreateDraft = {
  title: 'A Late Latte',
  kind: 'free',
  targetWords: 100
}

function topicCandidate(overrides: Partial<TopicCandidate> = {}): TopicCandidate {
  return {
    key: 'topic-1',
    title: 'A morning at the market',
    prompt: 'Describe a morning at a busy market and what you bought.',
    scenarioId: 'daily',
    focusCategory: '时态',
    whyL1: '用日常叙事练过去时。',
    starter: { text: 'I had arrived early.', glossL1: '我到得很早。' },
    targetWords: 100,
    unit: 'word',
    ...overrides
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('document store', () => {
  it('creates one document file with a derived unit and atomic content', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')

    const document = await store.create('p1', freeDraft)

    expect(document).toEqual({
      schemaVersion: 1,
      id: 'd1',
      meta: {
        title: 'A Late Latte',
        kind: 'free',
        targetWords: 100,
        unit: 'word',
        createdAt: '2026-11-21T08:00:00.000Z',
        updatedAt: '2026-11-21T08:00:00.000Z'
      },
      working: { type: 'doc', content: [{ type: 'paragraph' }] },
      versions: []
    })

    const documentDir = join(profilesDir, 'p1', 'documents')
    expect(await readdir(documentDir)).toEqual(['d1.json'])
    expect(JSON.parse(await readFile(join(documentDir, 'd1.json'), 'utf8'))).toEqual(document)
  })

  it('turns an empty title into 无标题 and trims a supplied one', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')

    const untitled = await store.create('p1', { kind: 'free', targetWords: 100 })
    const trimmed = await store.create('p1', {
      title: '  A Late Latte  ',
      kind: 'free',
      targetWords: 100
    })

    expect(untitled.meta.title).toBe('无标题')
    expect(trimmed.meta.title).toBe('A Late Latte')
  })

  it('derives the unit from the profile target, never from the caller', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    await writeProfile(profilesDir, 'p2', 'zh-Hans')

    const english = await store.create('p1', freeDraft)
    const chinese = await store.create('p2', freeDraft)

    expect(english.meta.unit).toBe('word')
    expect(chinese.meta.unit).toBe('character')
  })

  it('keeps practice metadata while the body starts blank', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')

    const document = await store.create('p1', {
      title: 'A Late Latte',
      kind: 'practice',
      scenarioId: 'daily',
      targetWords: 150
    })

    expect(document.meta.kind).toBe('practice')
    expect(document.meta.scenarioId).toBe('daily')
    expect(document.working).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
  })

  it('creates one practice document from a topic with metadata outside the body', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const candidate = topicCandidate()

    const document = await store.openOrCreateFromTopic('p1', {
      title: 'My market morning',
      targetWords: 150,
      candidate,
      generatedAt: '2026-11-22T08:00:00.000Z'
    })

    expect(document).toEqual({
      schemaVersion: 1,
      id: 'd1',
      meta: {
        title: 'My market morning',
        kind: 'practice',
        scenarioId: 'daily',
        targetWords: 150,
        unit: 'word',
        topic: {
          key: 'topic-1',
          title: 'A morning at the market',
          prompt: 'Describe a morning at a busy market and what you bought.',
          whyL1: '用日常叙事练过去时。',
          focusCategory: '时态',
          starter: { text: 'I had arrived early.', glossL1: '我到得很早。' },
          generatedAt: '2026-11-22T08:00:00.000Z'
        },
        createdAt: '2026-11-21T08:00:00.000Z',
        updatedAt: '2026-11-21T08:00:00.000Z'
      },
      working: { type: 'doc', content: [{ type: 'paragraph' }] },
      versions: []
    })

    // The prompt is metadata: the stored body is empty, so the count is zero.
    expect(extractTextFromTipTap(document.working)).toBe('')
    expect(JSON.stringify(document.working)).not.toContain(candidate.prompt)
    expect(await store.list('p1')).toEqual([
      { id: 'd1', meta: document.meta, wordCount: 0, hasVersions: false }
    ])
    expect(await readdir(join(profilesDir, 'p1', 'documents'))).toEqual(['d1.json'])
  })

  it('creates a practice document from the learner’s own topic (自拟题目)', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')

    const document = await store.createFromOwnTopic('p1', {
      prompt: 'Write an email to a friend about moving house.',
      targetWords: 120
    })

    expect(document.meta.kind).toBe('practice')
    expect(document.meta.title).toBe('无标题')
    expect(document.meta.targetWords).toBe(120)
    expect(document.meta.topic?.prompt).toBe('Write an email to a friend about moving house.')
    expect(document.meta.topic?.whyL1).toBe('')
    expect(document.meta.topic?.key).toMatch(/^own-/)
    // The prompt is metadata: the body starts blank.
    expect(extractTextFromTipTap(document.working)).toBe('')
    expect(await store.list('p1')).toHaveLength(1)
  })

  it('still opens raw document files with a generated topic and an empty own-topic why-line', async () => {
    // Legacy regression (CODING_STANDARDS.md): files seeded outside the
    // writer — the pre-change generated shape (why-line required) and the
    // own-topic shape (why-line empty) — must both open through list/get.
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const dir = join(profilesDir, 'p1', 'documents')
    await mkdir(dir, { recursive: true })
    const stamp = '2026-11-21T08:00:00.000Z'
    const rawDocument = (id: string, key: string, whyL1: string) => ({
      schemaVersion: 1,
      id,
      meta: {
        title: 'Seeded',
        kind: 'practice',
        scenarioId: 'daily',
        targetWords: 100,
        unit: 'word',
        createdAt: stamp,
        updatedAt: stamp,
        topic: {
          key,
          title: 'Seeded topic',
          prompt: 'Describe a morning at a busy market.',
          whyL1,
          generatedAt: stamp
        }
      },
      working: { type: 'doc', content: [{ type: 'paragraph' }] },
      versions: []
    })
    await writeFile(
      join(dir, 'd-old.json'),
      JSON.stringify(rawDocument('d-old', 'topic-1', '练过去时。'))
    )
    await writeFile(join(dir, 'd-own.json'), JSON.stringify(rawDocument('d-own', 'own-seeded', '')))

    const listed = await store.list('p1')
    expect(listed.map((entry) => entry.id).sort()).toEqual(['d-old', 'd-own'])
    expect((await store.get('p1', 'd-old'))?.meta.topic?.whyL1).toBe('练过去时。')
    expect((await store.get('p1', 'd-own'))?.meta.topic?.whyL1).toBe('')
  })

  it('counts only the working draft, never the stored topic block', async () => {
    const { store, profilesDir } = await storeAtTemp({
      now: ['2026-11-21T08:00:00.000Z', '2026-11-21T08:10:00.000Z']
    })
    await writeProfile(profilesDir, 'p1')
    const created = await store.openOrCreateFromTopic('p1', {
      targetWords: 100,
      candidate: topicCandidate(),
      generatedAt: '2026-11-22T08:00:00.000Z'
    })

    await store.saveWorking('p1', created.id, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'I went to the market.' }]
        }
      ]
    })

    const [summary] = await store.list('p1')
    expect(summary?.wordCount).toBe(5)
    expect((await store.get('p1', created.id)).meta.topic).toEqual(created.meta.topic)
  })

  it('is idempotent for one topic key, even after the panel edits title and target', async () => {
    const { store, profilesDir } = await storeAtTemp({ ids: ['d1', 'd2'] })
    await writeProfile(profilesDir, 'p1')
    const candidate = topicCandidate()

    const first = await store.openOrCreateFromTopic('p1', {
      title: 'My market morning',
      targetWords: 150,
      candidate,
      generatedAt: '2026-11-22T08:00:00.000Z'
    })
    const repeated = await store.openOrCreateFromTopic('p1', {
      title: 'My market morning',
      targetWords: 150,
      candidate,
      generatedAt: '2026-11-22T08:00:00.000Z'
    })
    const edited = await store.openOrCreateFromTopic('p1', {
      title: 'A different title',
      targetWords: 400,
      candidate,
      generatedAt: '2026-11-22T09:00:00.000Z'
    })

    expect(repeated.id).toBe(first.id)
    expect(edited.id).toBe(first.id)
    expect(edited.meta.title).toBe('My market morning')
    expect(edited.meta.targetWords).toBe(150)
    expect(edited.meta.topic).toEqual(first.meta.topic)
    expect(await store.list('p1')).toHaveLength(1)
    expect(await readdir(join(profilesDir, 'p1', 'documents'))).toEqual(['d1.json'])
  })

  it('creates exactly one document when the same topic is requested twice at once', async () => {
    const { store, profilesDir } = await storeAtTemp({ ids: ['d1', 'd2'] })
    await writeProfile(profilesDir, 'p1')
    const draft: DocumentFromTopicDraft = {
      targetWords: 100,
      candidate: topicCandidate(),
      generatedAt: '2026-11-22T08:00:00.000Z'
    }

    const [left, right] = await Promise.all([
      store.openOrCreateFromTopic('p1', draft),
      store.openOrCreateFromTopic('p1', draft)
    ])

    expect(left.id).toBe(right.id)
    expect(await readdir(join(profilesDir, 'p1', 'documents'))).toEqual(['d1.json'])
  })

  it('stores a custom scenario label and derives the character unit', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1', 'zh-Hans')
    const candidate = topicCandidate({
      scenarioId: undefined,
      scenarioLabel: '给邻居的便条',
      targetWords: 80,
      unit: 'character'
    })

    const document = await store.openOrCreateFromTopic('p1', {
      targetWords: 90,
      candidate,
      generatedAt: '2026-11-22T08:00:00.000Z'
    })

    expect(document.meta.title).toBe('无标题')
    expect(document.meta.scenarioId).toBeUndefined()
    expect(document.meta.targetWords).toBe(90)
    expect(document.meta.unit).toBe('character')
    expect(document.meta.topic?.scenarioLabel).toBe('给邻居的便条')
  })

  it('scopes one topic key to each profile', async () => {
    const { store, profilesDir } = await storeAtTemp({ ids: ['d1', 'd2'] })
    await writeProfile(profilesDir, 'p1')
    await writeProfile(profilesDir, 'p2')
    const draft: DocumentFromTopicDraft = {
      targetWords: 100,
      candidate: topicCandidate(),
      generatedAt: '2026-11-22T08:00:00.000Z'
    }

    const first = await store.openOrCreateFromTopic('p1', draft)
    const second = await store.openOrCreateFromTopic('p2', draft)

    expect(first.id).toBe('d1')
    expect(second.id).toBe('d2')
    expect(await store.list('p1')).toHaveLength(1)
    expect(await store.list('p2')).toHaveLength(1)
  })

  it('rejects an out-of-range target, an unknown profile and an unsafe id', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')

    await expect(store.create('p1', { kind: 'free', targetWords: 19 })).rejects.toThrow()
    await expect(store.create('p1', { kind: 'free', targetWords: 2001 })).rejects.toThrow()
    await expect(store.create('missing', freeDraft)).rejects.toThrow('profile-not-found')
    await expect(store.create('../p1', freeDraft)).rejects.toThrow('profile-id-invalid')
  })

  it('saves the working draft atomically and keeps meta and versions intact', async () => {
    const { store, profilesDir, dir } = await storeAtTemp({
      now: ['2026-11-21T08:00:00.000Z', '2026-11-21T08:10:00.000Z']
    })
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)

    const working = {
      type: 'doc' as const,
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Last weekend I went to a coffee shop.' }]
        }
      ]
    }
    const saved = await store.saveWorking('p1', created.id, working)

    expect(saved.working).toEqual(working)
    expect(saved.meta.createdAt).toBe('2026-11-21T08:00:00.000Z')
    expect(saved.meta.updatedAt).toBe('2026-11-21T08:10:00.000Z')
    expect(saved.meta.title).toBe(created.meta.title)
    expect(saved.versions).toEqual([])

    // A fresh store reads the same bytes: persistence survives a restart.
    const restarted = createDocumentStore(join(dir, 'profiles'))
    expect((await restarted.get('p1', created.id)).working).toEqual(working)
    expect(await readdir(join(profilesDir, 'p1', 'documents'))).toEqual(['d1.json'])
  })

  it('does not bump updatedAt or change the file when the draft is unchanged', async () => {
    const { store, profilesDir } = await storeAtTemp({
      now: ['2026-11-21T08:00:00.000Z', '2026-11-21T08:10:00.000Z', '2026-11-21T08:20:00.000Z']
    })
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const file = join(profilesDir, 'p1', 'documents', `${created.id}.json`)

    // Opening a document remounts the editor, which autosaves the same JSON.
    const blankBefore = await readFile(file, 'utf8')
    const blankResave = await store.saveWorking('p1', created.id, created.working)

    expect(blankResave).toEqual(created)
    expect(blankResave.meta.updatedAt).toBe(created.meta.updatedAt)
    expect(await readFile(file, 'utf8')).toBe(blankBefore)

    // The History repro: reopening a non-empty draft autosaves it unchanged.
    const working = {
      type: 'doc' as const,
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Last weekend I went to a coffee shop.' }]
        }
      ]
    }
    const saved = await store.saveWorking('p1', created.id, working)
    const before = await readFile(file, 'utf8')
    const unchanged = await store.saveWorking('p1', created.id, working)

    expect(saved.meta.updatedAt).toBe('2026-11-21T08:10:00.000Z')
    expect(unchanged).toEqual(saved)
    expect(unchanged).toEqual(await store.get('p1', created.id))
    expect(unchanged.meta.updatedAt).toBe(saved.meta.updatedAt)
    expect(await readFile(file, 'utf8')).toBe(before)
  })

  it('splits hard breaks into paragraphs on save and keeps versions untouched', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const review = await store.applyReview('p1', created.id, {
      text: 'First line\nsecond line.',
      issues: [],
      summaryL1: '清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 4,
      model: 'm',
      elapsedMs: 10
    })

    const saved = await store.saveWorking('p1', created.id, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'First line' },
            { type: 'hardBreak' },
            { type: 'text', text: 'second line.' }
          ]
        }
      ]
    })

    expect(saved.working).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'First line' }]
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'second line.' }]
        }
      ]
    })
    expect(saved.versions).toEqual(review.document.versions)
  })

  it('ignores legacy per-writing run keys and drops them on the next save', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const file = join(profilesDir, 'p1', 'documents', `${created.id}.json`)
    await writeFile(
      file,
      `${JSON.stringify(
        {
          ...created,
          meta: { ...created.meta, modelId: 'legacy-model', effort: 'high' }
        },
        null,
        2
      )}\n`,
      'utf8'
    )

    // A legacy draft uses the app-wide defaults; the prose is untouched.
    const loaded = await store.get('p1', created.id)
    expect(loaded.meta).not.toHaveProperty('modelId')
    expect(loaded.meta).not.toHaveProperty('effort')

    await store.saveWorking('p1', created.id, {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Fresh prose.' }] }]
    })
    const onDisk = JSON.parse(await readFile(file, 'utf8')) as {
      meta: Record<string, unknown>
    }
    expect(onDisk.meta).not.toHaveProperty('modelId')
    expect(onDisk.meta).not.toHaveProperty('effort')
    expect(onDisk.meta.title).toBe(created.meta.title)
  })

  it('keeps provider-defined effort as version provenance', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const { version } = await store.applyReview('p1', created.id, {
      text: 'I wrote a short line.',
      issues: [],
      summaryL1: '清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 5,
      model: 'custom-model',
      effort: 'xhigh',
      elapsedMs: 1000
    })

    expect(version.model).toBe('custom-model')
    expect(version.effort).toBe('xhigh')
    expect((await store.get('p1', created.id)).versions[0]?.effort).toBe('xhigh')
  })

  it('flags reviewed documents for History even when their draft is blank', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    await store.applyReview('p1', created.id, {
      text: 'I wrote a short line.',
      issues: [],
      summaryL1: '清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 5,
      model: 'deepseek-chat',
      elapsedMs: 1000
    })

    const [summary] = await store.list('p1')
    expect(summary).toMatchObject({ wordCount: 0, hasVersions: true })
  })

  it('rejects an unknown document and an unsafe document id', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')

    await expect(store.get('p1', 'missing')).rejects.toThrow('document-not-found')
    await expect(store.get('p1', '../p2')).rejects.toThrow('document-id-invalid')
    await expect(
      store.saveWorking('p1', 'missing', { type: 'doc', content: [{ type: 'paragraph' }] })
    ).rejects.toThrow('document-not-found')
  })

  it('keeps documents isolated per profile', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    await writeProfile(profilesDir, 'p2')
    const document = await store.create('p1', freeDraft)

    await expect(store.get('p2', document.id)).rejects.toThrow('document-not-found')
    expect(await store.list('p2')).toEqual([])
  })

  it('appends one flat version for changed text', async () => {
    const { store, profilesDir } = await storeAtTemp({
      now: ['2026-11-21T08:00:00.000Z', '2026-11-21T08:10:00.000Z']
    })
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)

    const result = await store.applyReview('p1', created.id, {
      text: 'Last weekend I go to a coffee shop.',
      issues: [
        {
          id: 'i1',
          quote: 'go',
          start: 15,
          end: 17,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '上周末的事用过去时。'
        }
      ],
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 7,
      model: 'deepseek-chat',
      elapsedMs: 4200
    })

    expect(result.replaced).toBe(false)
    expect(result.version).toEqual({
      id: 'v1',
      documentId: created.id,
      reviewedAt: '2026-11-21T08:10:00.000Z',
      text: 'Last weekend I go to a coffee shop.',
      issues: [
        {
          id: 'i1',
          quote: 'go',
          start: 15,
          end: 17,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '上周末的事用过去时。'
        }
      ],
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 7,
      model: 'deepseek-chat',
      elapsedMs: 4200
    })
    expect(result.document.versions).toHaveLength(1)
    expect(result.document.meta.updatedAt).toBe('2026-11-21T08:00:00.000Z')
  })

  it('replaces the report of the latest version when the text is unchanged', async () => {
    const { store, profilesDir } = await storeAtTemp({
      now: ['2026-11-21T08:00:00.000Z', '2026-11-21T08:10:00.000Z', '2026-11-21T08:20:00.000Z']
    })
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const text = 'Last weekend I go to a coffee shop.'
    const first = await store.applyReview('p1', created.id, {
      text,
      issues: [],
      summaryL1: '第一次小结。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 7,
      model: 'model-a',
      elapsedMs: 1000
    })

    const second = await store.applyReview('p1', created.id, {
      text,
      issues: [],
      summaryL1: '第二次小结。',
      estimatedLevel: { framework: 'cefr', level: 'B2' },
      wordCount: 7,
      model: 'model-b',
      elapsedMs: 2000
    })

    expect(second.replaced).toBe(true)
    expect(second.version.id).toBe(first.version.id)
    expect(second.document.versions).toHaveLength(1)
    expect(second.document.versions[0]).toMatchObject({
      summaryL1: '第二次小结。',
      estimatedLevel: { framework: 'cefr', level: 'B2' },
      model: 'model-b',
      elapsedMs: 2000,
      reviewedAt: '2026-11-21T08:20:00.000Z'
    })
  })

  it('keeps a matching issue id when an unchanged report is replaced', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const text = 'Last weekend I go to a coffee shop.'
    const issue = {
      id: 'i-old',
      quote: 'go',
      start: 15,
      end: 17,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
    await store.applyReview('p1', created.id, {
      text,
      issues: [issue],
      summaryL1: '第一次小结。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 7,
      model: 'model-a',
      elapsedMs: 1000
    })

    const second = await store.applyReview('p1', created.id, {
      text,
      issues: [
        // Same normalized quote, span, and category under a fresh run id.
        { ...issue, id: 'i-new', quote: '  go ' },
        {
          id: 'i-new-2',
          quote: 'coffee',
          start: 24,
          end: 30,
          category: '用词',
          suggestedFix: 'café',
          explanationL1: '更具体。'
        }
      ],
      summaryL1: '第二次小结。',
      estimatedLevel: { framework: 'cefr', level: 'B2' },
      wordCount: 7,
      model: 'model-b',
      elapsedMs: 2000
    })

    expect(second.replaced).toBe(true)
    expect(second.version.issues.map((entry) => entry.id)).toEqual(['i-old', 'i-new-2'])
  })

  it('persists per-issue follow-up messages on the reviewed version', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const reviewed = await store.applyReview('p1', created.id, {
      text: 'Last weekend I go to a coffee shop.',
      issues: [
        {
          id: 'i1',
          quote: 'go',
          start: 15,
          end: 17,
          category: '时态',
          suggestedFix: 'went',
          explanationL1: '上周末的事用过去时。'
        }
      ],
      summaryL1: '整体清楚。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 7,
      model: 'deepseek-chat',
      elapsedMs: 1000
    })

    await store.appendDiscussionMessage('p1', created.id, reviewed.version.id, 'i1', {
      id: 'm1',
      role: 'user',
      text: '为什么这里用 went？',
      createdAt: '2026-11-21T08:10:00.000Z'
    })
    await store.appendDiscussionMessage('p1', created.id, reviewed.version.id, 'i1', {
      id: 'm2',
      role: 'assistant',
      text: '因为 last weekend 指过去的时间。',
      createdAt: '2026-11-21T08:11:00.000Z'
    })

    const reloaded = await store.get('p1', created.id)
    expect(reloaded.versions[0]?.discussions?.i1?.messages).toEqual([
      {
        id: 'm1',
        role: 'user',
        text: '为什么这里用 went？',
        createdAt: '2026-11-21T08:10:00.000Z'
      },
      {
        id: 'm2',
        role: 'assistant',
        text: '因为 last weekend 指过去的时间。',
        createdAt: '2026-11-21T08:11:00.000Z'
      }
    ])
    await expect(
      store.appendDiscussionMessage('p1', created.id, reviewed.version.id, 'missing', {
        id: 'm3',
        role: 'user',
        text: 'unknown issue',
        createdAt: '2026-11-21T08:12:00.000Z'
      })
    ).rejects.toThrow('issue-not-found')
  })

  it('keeps threads on preserved issues and leaves them on a changed version', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const issue = {
      id: 'i-old',
      quote: 'go',
      start: 15,
      end: 17,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
    const first = await store.applyReview('p1', created.id, {
      text: 'Last weekend I go to a coffee shop.',
      issues: [issue],
      summaryL1: '第一次小结。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 7,
      model: 'model-a',
      elapsedMs: 1000
    })
    await store.appendDiscussionMessage('p1', created.id, first.version.id, 'i-old', {
      id: 'm1',
      role: 'user',
      text: '为什么？',
      createdAt: '2026-11-21T08:10:00.000Z'
    })

    const unchanged = await store.applyReview('p1', created.id, {
      text: 'Last weekend I go to a coffee shop.',
      issues: [{ ...issue, id: 'i-fresh' }],
      summaryL1: '第二次小结。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 7,
      model: 'model-b',
      elapsedMs: 1200
    })
    expect(unchanged.version.id).toBe(first.version.id)
    expect(unchanged.version.issues[0]?.id).toBe('i-old')
    expect(unchanged.version.discussions?.['i-old']?.messages[0]?.text).toBe('为什么？')

    const changed = await store.applyReview('p1', created.id, {
      text: 'Last weekend I went to a coffee shop.',
      issues: [{ ...issue, id: 'i-new', quote: 'go', start: 15, end: 17 }],
      summaryL1: '第三次小结。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 7,
      model: 'model-c',
      elapsedMs: 1400
    })
    expect(changed.replaced).toBe(false)
    expect(changed.version.discussions).toBeUndefined()
    expect(changed.document.versions[0]?.discussions?.['i-old']?.messages[0]?.text).toBe('为什么？')
  })

  it('appends a new version when the text differs from the latest, even if it matches an older one', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const review = (text: string) => ({
      text,
      issues: [],
      summaryL1: '小结。',
      estimatedLevel: { framework: 'cefr' as const, level: 'B1' },
      wordCount: 5,
      model: 'm',
      elapsedMs: 10
    })

    await store.applyReview('p1', created.id, review('First text.'))
    await store.applyReview('p1', created.id, review('Second text.'))
    const third = await store.applyReview('p1', created.id, review('First text.'))

    expect(third.replaced).toBe(false)
    expect(third.document.versions.map((version) => version.text)).toEqual([
      'First text.',
      'Second text.',
      'First text.'
    ])
  })

  it('keeps the version in the file across a restart', async () => {
    const { store, profilesDir, dir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    await store.applyReview('p1', created.id, {
      text: 'Some text.',
      issues: [],
      summaryL1: '小结。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 2,
      model: 'm',
      elapsedMs: 10
    })

    const restarted = createDocumentStore(join(dir, 'profiles'))
    const reloaded = await restarted.get('p1', created.id)
    expect(reloaded.versions).toHaveLength(1)
    expect(reloaded.versions[0]?.text).toBe('Some text.')
  })

  it('lists newest first with live word counts and skips a corrupt file', async () => {
    const warnings: string[] = []
    const { store, profilesDir, dir } = await storeAtTemp({
      now: ['2026-11-21T08:00:00.000Z', '2026-11-21T08:10:00.000Z', '2026-11-21T08:20:00.000Z']
    })
    await writeProfile(profilesDir, 'p1')
    const first = await store.create('p1', freeDraft)
    await store.saveWorking('p1', first.id, {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'one two three' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'four five' }] }
      ]
    })
    const second = await store.create('p1', { ...freeDraft, title: 'Second' })

    await writeFile(join(dir, 'profiles', 'p1', 'documents', 'broken.json'), '{', 'utf8')
    const restarted = createDocumentStore(join(dir, 'profiles'), {
      onWarning: (m) => warnings.push(m)
    })
    const list = await restarted.list('p1')

    expect(list.map((entry) => entry.id)).toEqual([second.id, first.id])
    expect(list[0]?.meta.title).toBe('Second')
    expect(list[0]?.wordCount).toBe(0)
    expect(list[1]?.wordCount).toBe(5)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('broken.json')
  })
})

describe('improvement versions', () => {
  it('appends an immutable improvement without touching the living draft', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)

    const result = await store.applyImprovement('p1', created.id, {
      text: 'Last weekend I go to a coffee shop.',
      wordCount: 8,
      model: 'model-a',
      elapsedMs: 900,
      improvement: {
        text: 'Last weekend I went to a coffee shop.',
        notesL1: ['过去时保持一致。', '句子结构清楚。', '地点更具体。'],
        goalLevel: { framework: 'cefr', level: 'B1' }
      }
    })

    expect(result.version).toMatchObject({
      mode: 'improvement',
      text: 'Last weekend I go to a coffee shop.',
      issues: [],
      improvement: {
        text: 'Last weekend I went to a coffee shop.',
        notesL1: ['过去时保持一致。', '句子结构清楚。', '地点更具体。'],
        goalLevel: { framework: 'cefr', level: 'B1' }
      }
    })
    const stored = await store.get('p1', created.id)
    expect(stored.working).toEqual(created.working)
    expect(stored.versions).toHaveLength(1)
  })

  it('stores an optional withheld-note count without rewriting old versions', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)

    const result = await store.applyImprovement('p1', created.id, {
      text: 'Last weekend I go to a coffee shop.',
      wordCount: 8,
      model: 'model-a',
      elapsedMs: 900,
      improvement: {
        text: 'Last weekend I went to a coffee shop.',
        notesL1: ['过去时保持一致。'],
        goalLevel: { framework: 'cefr', level: 'B1' },
        notesWithheld: 2
      }
    })

    expect(result.version.improvement?.notesWithheld).toBe(2)
    const stored = await store.get('p1', created.id)
    expect(stored.versions[0]?.improvement?.notesWithheld).toBe(2)
  })

  it('never replaces an improvement with a correctness report for the same text', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const text = 'Last weekend I go to a coffee shop.'

    const improvement = await store.applyImprovement('p1', created.id, {
      text,
      wordCount: 8,
      model: 'model-a',
      elapsedMs: 900,
      improvement: {
        text: 'Last weekend I went to a coffee shop.',
        notesL1: ['过去时保持一致。', '句子结构清楚。', '地点更具体。'],
        goalLevel: { framework: 'cefr', level: 'B1' }
      }
    })
    const review = await store.applyReview('p1', created.id, {
      text,
      issues: [],
      summaryL1: '没有发现问题。',
      estimatedLevel: { framework: 'cefr', level: 'B1' },
      wordCount: 8,
      model: 'model-b',
      elapsedMs: 1000
    })

    expect(improvement.replaced).toBe(false)
    expect(review.replaced).toBe(false)
    const stored = await store.get('p1', created.id)
    expect(stored.versions.map((version) => version.mode ?? 'correctness')).toEqual([
      'improvement',
      'correctness'
    ])
    expect(stored.versions[0]?.improvement?.text).toBe('Last weekend I went to a coffee shop.')
  })

  it('reads a legacy version without a mode as a full correctness report', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const file = join(profilesDir, 'p1', 'documents', `${created.id}.json`)
    await writeFile(
      file,
      `${JSON.stringify(
        {
          ...created,
          versions: [
            {
              id: 'v-legacy',
              documentId: created.id,
              reviewedAt: '2026-11-21T08:10:00.000Z',
              text: 'Last weekend I go to a coffee shop.',
              issues: [],
              summaryL1: '整体清楚。',
              estimatedLevel: { framework: 'cefr', level: 'B1' },
              wordCount: 8,
              model: 'legacy-model',
              elapsedMs: 1000
            }
          ]
        },
        null,
        2
      )}\n`,
      'utf8'
    )

    const loaded = await store.get('p1', created.id)
    expect(loaded.versions[0]?.mode).toBeUndefined()
    expect(loaded.versions[0]?.summaryL1).toBe('整体清楚。')
  })

  it('reads a legacy refinement version even when the startup migration was skipped', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')
    const created = await store.create('p1', freeDraft)
    const file = join(profilesDir, 'p1', 'documents', `${created.id}.json`)
    const bytes = `${JSON.stringify(
      {
        ...created,
        versions: [
          {
            id: 'v-legacy-improvement',
            documentId: created.id,
            reviewedAt: '2026-11-21T08:20:00.000Z',
            mode: 'refinement',
            text: 'Last weekend I go to a coffee shop.',
            issues: [],
            wordCount: 8,
            model: 'legacy-model',
            elapsedMs: 900,
            refinement: {
              text: 'Last weekend I went to a coffee shop.',
              notesL1: ['过去时保持一致。'],
              goalLevel: { framework: 'cefr', level: 'B1' }
            }
          }
        ]
      },
      null,
      2
    )}\n`
    await writeFile(file, bytes, 'utf8')

    const loaded = await store.get('p1', created.id)

    expect(loaded.versions[0]?.mode).toBe('improvement')
    expect(loaded.versions[0]?.improvement).toEqual({
      text: 'Last weekend I went to a coffee shop.',
      notesL1: ['过去时保持一致。'],
      goalLevel: { framework: 'cefr', level: 'B1' }
    })
    expect(loaded.versions[0]).not.toHaveProperty('refinement')
    // A read never rewrites the file; the startup migration owns that write.
    expect(await readFile(file, 'utf8')).toBe(bytes)
  })
})
