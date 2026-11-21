import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { DocumentCreateDraft, ProfileSettings } from '@sema/shared'
import { createDocumentStore } from './document-store'

const tempDirs: string[] = []

interface FixtureOptions {
  ids?: string[]
  now?: string[]
}

async function storeAtTemp({ ids = ['d1', 'd2'], now = [] }: FixtureOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sema-documents-'))
  tempDirs.push(dir)
  const profilesDir = join(dir, 'profiles')
  let idIndex = 0
  let nowIndex = 0
  return {
    dir,
    profilesDir,
    store: createDocumentStore(profilesDir, {
      newId: () => ids[idIndex++] ?? `d${idIndex}`,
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

  it('rejects an out-of-range target, an unknown profile and an unsafe id', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await writeProfile(profilesDir, 'p1')

    await expect(store.create('p1', { kind: 'free', targetWords: 49 })).rejects.toThrow()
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
