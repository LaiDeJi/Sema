import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ProfileDraft } from '@sema/shared'
import { createProfileStore } from './profile-store'

const tempDirs: string[] = []

async function storeAtTemp(ids: string[] = ['p1']) {
  const dir = await mkdtemp(join(tmpdir(), 'sema-profile-'))
  tempDirs.push(dir)
  let index = 0
  const newId = (): string => ids[index++] ?? `p${index}`
  return {
    dir,
    profilesDir: join(dir, 'profiles'),
    pointerFile: join(dir, 'profiles.json'),
    newId,
    store: createProfileStore(join(dir, 'profiles'), join(dir, 'profiles.json'), { newId })
  }
}

const draft: ProfileDraft = {
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: [{ kind: 'preset', id: 'daily' }]
}

const secondDraft: ProfileDraft = {
  ...draft,
  name: '佐藤',
  l1: 'ja',
  targetLanguage: 'zh-Hans',
  uiLanguage: 'ja',
  level: { framework: 'hsk', level: '4' },
  scenarios: [{ kind: 'custom', text: '旅行日记' }]
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('profile store', () => {
  it('starts empty when no profile directory exists', async () => {
    const { store } = await storeAtTemp()

    expect(await store.list()).toEqual({ activeId: null, profiles: [], warnings: [] })
  })

  it('writes one settings.json atomically and makes it active', async () => {
    const { store, profilesDir } = await storeAtTemp()

    const created = await store.create(draft)

    expect(created).toEqual({ schemaVersion: 1, id: 'p1', ...draft })
    const profileDir = join(profilesDir, 'p1')
    expect(await readdir(profileDir)).toEqual(['settings.json'])
    const raw = JSON.parse(await readFile(join(profileDir, 'settings.json'), 'utf8')) as Record<
      string,
      unknown
    >
    expect(raw).toEqual(created)
    expect(raw['provider']).toBeUndefined()

    expect(await store.list()).toEqual({ activeId: 'p1', profiles: [created], warnings: [] })
  })

  it('keeps the active profile and creation order across a restart', async () => {
    const { dir, newId } = await storeAtTemp(['p1', 'p2'])
    const first = createProfileStore(join(dir, 'profiles'), join(dir, 'profiles.json'), { newId })
    await first.create(draft)
    await first.create(secondDraft)

    let index = 2
    const restarted = createProfileStore(join(dir, 'profiles'), join(dir, 'profiles.json'), {
      newId: () => `p${++index}`
    })
    const list = await restarted.list()

    expect(list.profiles.map((profile) => profile.name)).toEqual(['林', '佐藤'])
    expect(list.activeId).toBe('p2')
    expect(await restarted.setActive('p1')).toEqual(list.profiles[0])
    expect((await restarted.list()).activeId).toBe('p1')
  })

  it('rejects an unknown profile id', async () => {
    const { store } = await storeAtTemp()
    await store.create(draft)

    await expect(store.setActive('missing')).rejects.toThrow('profile-not-found')
    expect((await store.list()).activeId).toBe('p1')
  })

  it('drops a stale provider key and unknown keys with a warning', async () => {
    const { profilesDir, pointerFile } = await storeAtTemp()
    const profileDir = join(profilesDir, 'p1')
    await mkdir(profileDir, { recursive: true })
    const stored: Record<string, unknown> = {
      schemaVersion: 1,
      id: 'p1',
      ...draft,
      provider: { id: 'deepseek', modelId: 'deepseek-chat' },
      legacy: true
    }
    await writeFile(join(profileDir, 'settings.json'), JSON.stringify(stored), 'utf8')

    const warnings: string[] = []
    const store = createProfileStore(profilesDir, pointerFile, {
      onWarning: (warning) => warnings.push(warning)
    })
    const list = await store.list()

    expect(list.profiles).toHaveLength(1)
    expect(list.profiles[0]).toEqual({ schemaVersion: 1, id: 'p1', ...draft })
    expect(warnings.join('\n')).toContain('provider')
    expect(warnings.join('\n')).toContain('legacy')
  })

  it('skips a corrupt profile instead of losing the whole list', async () => {
    const { dir, profilesDir, pointerFile } = await storeAtTemp(['p1', 'p2'])
    const first = createProfileStore(profilesDir, pointerFile, { newId: () => 'p1' })
    await first.create(draft)
    await mkdir(join(profilesDir, 'bad'), { recursive: true })
    await writeFile(join(profilesDir, 'bad', 'settings.json'), '{ not json', 'utf8')

    const warnings: string[] = []
    const store = createProfileStore(join(dir, 'profiles'), join(dir, 'profiles.json'), {
      onWarning: (warning) => warnings.push(warning)
    })
    const list = await store.list()

    expect(list.profiles.map((profile) => profile.id)).toEqual(['p1'])
    expect(list.activeId).toBe('p1')
    expect(warnings.some((warning) => warning.includes('bad'))).toBe(true)
  })

  it('rolls the profile file back when the active pointer cannot be written', async () => {
    const { store, dir, profilesDir } = await storeAtTemp()
    // A directory at the pointer path makes the atomic rename fail.
    await mkdir(join(dir, 'profiles.json'), { recursive: true })

    await expect(store.create(draft)).rejects.toThrow()
    expect(await exists(join(profilesDir, 'p1', 'settings.json'))).toBe(false)
    expect((await readdir(dir)).filter((name) => name.startsWith('profiles.json.tmp-'))).toEqual([])
  })

  it('falls back to the first profile when the active id is stale', async () => {
    const { profilesDir, pointerFile } = await storeAtTemp(['p1'])
    const store = createProfileStore(profilesDir, pointerFile, { newId: () => 'p1' })
    await store.create(draft)
    await writeFile(
      pointerFile,
      JSON.stringify({ schemaVersion: 1, activeId: 'gone', order: ['gone', 'p1'] }),
      'utf8'
    )

    const list = await store.list()
    expect(list.activeId).toBe('p1')
    expect(list.profiles).toHaveLength(1)
  })
})
