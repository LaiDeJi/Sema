import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TOPIC_PROMPT_MAX, TOPIC_WHY_MAX, type TopicBatch } from '@sema/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { createTopicBatchStore } from './batch-store'

const batch: TopicBatch = {
  id: 'batch-1',
  createdAt: '2026-11-24T08:00:00.000Z',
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
  candidates: [
    {
      key: 'topic-1',
      title: 'A morning at the market',
      prompt: 'Describe a morning at a busy market.',
      whyL1: '用日常叙事。',
      starter: {
        text: 'I had just arrived when the rain started.',
        glossL1: '我刚到，雨就下起来了。'
      },
      targetWords: 100,
      unit: 'word'
    }
  ]
}

const roots: string[] = []

async function fixture(): Promise<{ dir: string; profilesDir: string; warnings: string[] }> {
  const dir = await mkdtemp(join(tmpdir(), 'sema-topic-store-'))
  roots.push(dir)
  const profilesDir = join(dir, 'profiles')
  const warnings: string[] = []
  await mkdir(join(profilesDir, 'p1'), { recursive: true })
  return { dir, profilesDir, warnings }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('topic batch store', () => {
  it('writes and reloads the latest visible batch atomically', async () => {
    const { profilesDir, warnings } = await fixture()
    const store = createTopicBatchStore(profilesDir, {
      onWarning: (message) => warnings.push(message)
    })

    await store.save('p1', batch)

    expect(await store.load('p1')).toEqual(batch)
    expect(warnings).toEqual([])
    const files = await readdir(join(profilesDir, 'p1', 'topics'))
    expect(files).toEqual(['last-batch.json'])
    expect(files.some((name) => name.includes('.tmp-'))).toBe(false)
    const raw = JSON.parse(
      await readFile(join(profilesDir, 'p1', 'topics', 'last-batch.json'), 'utf8')
    ) as { schemaVersion: number }
    expect(raw.schemaVersion).toBe(1)
  })

  it('returns null when no batch was saved and skips a corrupt file', async () => {
    const { profilesDir, warnings } = await fixture()
    const store = createTopicBatchStore(profilesDir, {
      onWarning: (message) => warnings.push(message)
    })

    expect(await store.load('p1')).toBeNull()

    await mkdir(join(profilesDir, 'p1', 'topics'), { recursive: true })
    await writeFile(join(profilesDir, 'p1', 'topics', 'last-batch.json'), '{ nope', 'utf8')
    expect(await store.load('p1')).toBeNull()
    expect(warnings[0]).toContain('not JSON')
  })

  it('drops a stored candidate whose brief sits at the length cap', async () => {
    const { profilesDir } = await fixture()
    const store = createTopicBatchStore(profilesDir)
    await store.save('p1', {
      ...batch,
      candidates: [
        { ...batch.candidates[0]!, key: 'topic-corrupt', prompt: 'a'.repeat(TOPIC_PROMPT_MAX) },
        {
          ...batch.candidates[0]!,
          key: 'topic-clean',
          title: 'An evening at the market',
          prompt: 'Describe an evening at a busy market.'
        }
      ]
    })

    const loaded = await store.load('p1')
    expect(loaded?.candidates.map((candidate) => candidate.key)).toEqual(['topic-clean'])
  })

  it('returns null when every stored candidate sits at a length cap', async () => {
    const { profilesDir } = await fixture()
    const store = createTopicBatchStore(profilesDir)
    await store.save('p1', {
      ...batch,
      candidates: [
        { ...batch.candidates[0]!, prompt: 'a'.repeat(TOPIC_PROMPT_MAX) },
        {
          ...batch.candidates[0]!,
          key: 'topic-corrupt-2',
          whyL1: 'x'.repeat(TOPIC_WHY_MAX)
        }
      ]
    })

    expect(await store.load('p1')).toBeNull()
  })

  it('clears the file without failing when it is already absent', async () => {
    const { profilesDir } = await fixture()
    const store = createTopicBatchStore(profilesDir)

    await store.clear('p1')
    await store.save('p1', batch)
    await store.clear('p1')

    expect(await store.load('p1')).toBeNull()
  })
})
