import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MODEL_TEXT_MAX_CHARS, type ModelText } from '@sema/shared'
import { createModelTextStore, modelTextFileName } from './model-store'

const model: ModelText = {
  topicKey: 'topic-1',
  topic: {
    key: 'topic-1',
    title: 'Email',
    prompt: 'Write an email asking for an extension.',
    whyL1: '',
    generatedAt: '2026-12-21T00:00:00.000Z'
  },
  text: 'Dear teacher, I am writing to ask for a short extension.',
  notesL1: ['「Dear teacher」opens politely.'],
  goalLevel: { framework: 'cefr', level: 'B2' },
  model: 'test-model',
  generatedAt: '2026-12-21T01:00:00.000Z',
  promptVersion: '2026-12-21.2',
  basis: { l1: 'zh-Hans', targetLanguage: 'en', unit: 'word', targetWords: 120 }
}

async function tempProfiles(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'sema-model-text-'))
}

describe('model text store', () => {
  it('saves and loads one model per topic key under topics/model-texts', async () => {
    const profilesDir = await tempProfiles()
    const store = createModelTextStore(profilesDir)
    await store.save('profile-1', model)

    expect(await store.load('profile-1', 'topic-1')).toEqual(model)
    const raw = JSON.parse(
      await readFile(
        join(profilesDir, 'profile-1', 'topics', 'model-texts', modelTextFileName('topic-1')),
        'utf8'
      )
    ) as { schemaVersion: number }
    expect(raw.schemaVersion).toBe(1)
  })

  it('keeps models for different topic keys apart', async () => {
    const profilesDir = await tempProfiles()
    const store = createModelTextStore(profilesDir)
    await store.save('profile-1', model)
    await store.save('profile-1', {
      ...model,
      topicKey: 'topic-2',
      topic: { ...model.topic, key: 'topic-2' }
    })

    expect((await store.load('profile-1', 'topic-2'))?.topicKey).toBe('topic-2')
    expect(await store.load('profile-1', 'topic-unknown')).toBeNull()
  })

  it('returns null for a missing file', async () => {
    const store = createModelTextStore(await tempProfiles())
    expect(await store.load('profile-1', 'topic-1')).toBeNull()
  })

  it('returns null for corrupt JSON instead of throwing', async () => {
    const profilesDir = await tempProfiles()
    const store = createModelTextStore(profilesDir, { onWarning: () => {} })
    const dir = join(profilesDir, 'profile-1', 'topics', 'model-texts')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, modelTextFileName('topic-1')), 'not json', 'utf8')
    expect(await store.load('profile-1', 'topic-1')).toBeNull()
  })

  it('still opens a pre-launch shape with unknown fields (legacy regression)', async () => {
    // Seeded with the shape a first build could have written: an extra
    // provenance field main did not model yet. Reading must reconcile it, not
    // drop the learner's stored model.
    const profilesDir = await tempProfiles()
    const store = createModelTextStore(profilesDir, { onWarning: () => {} })
    const dir = join(profilesDir, 'profile-1', 'topics', 'model-texts')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, modelTextFileName('topic-1')),
      JSON.stringify({
        schemaVersion: 1,
        legacyProvenance: 'old-build',
        modelText: { ...model, legacyNote: 'x' }
      }),
      'utf8'
    )
    const loaded = await store.load('profile-1', 'topic-1')
    expect(loaded?.text).toBe(model.text)
    expect(loaded?.topicKey).toBe('topic-1')
  })

  it('strips unknown fields inside nested topic starter and goal level', async () => {
    const profilesDir = await tempProfiles()
    const store = createModelTextStore(profilesDir, { onWarning: () => {} })
    const dir = join(profilesDir, 'profile-1', 'topics', 'model-texts')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, modelTextFileName('topic-1')),
      JSON.stringify({
        schemaVersion: 1,
        modelText: {
          ...model,
          goalLevel: { ...model.goalLevel, futureField: 'x' },
          topic: {
            ...model.topic,
            starter: { text: 'Opening sentence here.', glossL1: '释义。', futureField: 1 }
          }
        }
      }),
      'utf8'
    )
    const loaded = await store.load('profile-1', 'topic-1')
    expect(loaded?.text).toBe(model.text)
    expect(loaded?.topic.starter?.text).toBe('Opening sentence here.')
  })

  it('reads an unrecognized newer store schemaVersion as no model', async () => {
    const profilesDir = await tempProfiles()
    const store = createModelTextStore(profilesDir, { onWarning: () => {} })
    const dir = join(profilesDir, 'profile-1', 'topics', 'model-texts')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, modelTextFileName('topic-1')),
      JSON.stringify({ schemaVersion: 2, modelText: model }),
      'utf8'
    )
    expect(await store.load('profile-1', 'topic-1')).toBeNull()
  })

  it('filters a stored model whose text sits exactly at the cap (ADR-0006)', async () => {
    const profilesDir = await tempProfiles()
    const store = createModelTextStore(profilesDir, { onWarning: () => {} })
    const dir = join(profilesDir, 'profile-1', 'topics', 'model-texts')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, modelTextFileName('topic-1')),
      JSON.stringify({
        schemaVersion: 1,
        modelText: { ...model, text: 'a'.repeat(MODEL_TEXT_MAX_CHARS) }
      }),
      'utf8'
    )
    expect(await store.load('profile-1', 'topic-1')).toBeNull()
  })

  it('rejects a stored model filed under another topic key', async () => {
    const profilesDir = await tempProfiles()
    const store = createModelTextStore(profilesDir, { onWarning: () => {} })
    const dir = join(profilesDir, 'profile-1', 'topics', 'model-texts')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, modelTextFileName('topic-1')),
      JSON.stringify({ schemaVersion: 1, modelText: { ...model, topicKey: 'topic-other' } }),
      'utf8'
    )
    expect(await store.load('profile-1', 'topic-1')).toBeNull()
  })
})
