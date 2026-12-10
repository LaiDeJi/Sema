import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ProfileDraft, ProfileUpdateChanges } from '@sema/shared'
import { buildLevelJournalEvent } from '@sema/shared'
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

    expect(await store.list()).toEqual({
      activeId: null,
      profiles: [],
      appearance: 'system',
      warnings: []
    })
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

    expect(await store.list()).toEqual({
      activeId: 'p1',
      profiles: [created],
      appearance: 'system',
      warnings: []
    })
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

  it('updates one preference and leaves every other field untouched', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await store.create(draft)

    const updated = await store.update('p1', { name: '  林林  ' })

    expect(updated).toEqual({ schemaVersion: 1, id: 'p1', ...draft, name: '林林' })
    const raw = JSON.parse(
      await readFile(join(profilesDir, 'p1', 'settings.json'), 'utf8')
    ) as Record<string, unknown>
    expect(raw).toEqual(updated)
    expect((await store.list()).profiles[0]).toEqual(updated)
  })

  it('merges several preference fields and keeps the language pair', async () => {
    const { store } = await storeAtTemp()
    await store.create(draft)

    const updated = await store.update('p1', {
      uiLanguage: 'ja',
      level: { framework: 'cefr', level: 'C1' },
      scenarios: [{ kind: 'preset', id: 'travel' }]
    })

    expect(updated.l1).toBe('zh-Hans')
    expect(updated.targetLanguage).toBe('en')
    expect(updated.uiLanguage).toBe('ja')
    expect(updated.level).toEqual({ framework: 'cefr', level: 'C1' })
    expect(updated.scenarios).toEqual([{ kind: 'preset', id: 'travel' }])
  })

  it('rejects the language pair, provider data, and unknown ids', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await store.create(draft)
    const before = await readFile(join(profilesDir, 'p1', 'settings.json'), 'utf8')

    for (const forbidden of [
      { l1: 'ja' },
      { targetLanguage: 'ja' },
      { provider: { id: 'deepseek' } }
    ]) {
      await expect(
        store.update('p1', forbidden as unknown as ProfileUpdateChanges)
      ).rejects.toThrow()
    }
    await expect(store.update('missing', { name: '林林' })).rejects.toThrow('profile-not-found')

    expect(await readFile(join(profilesDir, 'p1', 'settings.json'), 'utf8')).toBe(before)
  })

  it('stores a level-suggestion dismissal and clears it on null', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await store.create(draft)
    const dismissal = { at: '2026-11-21T06:00:00.000Z', framework: 'cefr' as const, level: 'B2' }

    const dismissed = await store.update('p1', { levelSuggestionDismissal: dismissal })
    expect(dismissed.levelSuggestionDismissal).toEqual(dismissal)
    expect((await store.list()).profiles[0]?.levelSuggestionDismissal).toEqual(dismissal)

    const cleared = await store.update('p1', { levelSuggestionDismissal: null })
    expect(cleared.levelSuggestionDismissal).toBeUndefined()
    const raw = JSON.parse(
      await readFile(join(profilesDir, 'p1', 'settings.json'), 'utf8')
    ) as Record<string, unknown>
    expect('levelSuggestionDismissal' in raw).toBe(false)
    expect((await store.list()).profiles[0]?.levelSuggestionDismissal).toBeUndefined()
  })

  it('keeps an existing dismissal when an unrelated preference changes', async () => {
    const { store } = await storeAtTemp()
    await store.create(draft)
    const dismissal = { at: '2026-11-21T06:00:00.000Z', framework: 'cefr' as const, level: 'B2' }
    await store.update('p1', { levelSuggestionDismissal: dismissal })

    const renamed = await store.update('p1', { name: '林林' })
    expect(renamed.levelSuggestionDismissal).toEqual(dismissal)
  })

  it('stores a written variety and resets it on null (ADR-0001)', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await store.create(draft)

    const updated = await store.update('p1', { targetVariety: 'en-GB' })
    expect(updated.targetVariety).toBe('en-GB')
    expect((await store.list()).profiles[0]?.targetVariety).toBe('en-GB')

    const cleared = await store.update('p1', { targetVariety: null })
    expect(cleared.targetVariety).toBeUndefined()
    const raw = JSON.parse(
      await readFile(join(profilesDir, 'p1', 'settings.json'), 'utf8')
    ) as Record<string, unknown>
    expect('targetVariety' in raw).toBe(false)
    expect((await store.list()).profiles[0]?.targetVariety).toBeUndefined()
  })

  it('applies a level without rewriting journal events', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await store.create(draft)
    const journalFile = join(profilesDir, 'p1', 'journal', 'events.jsonl')
    await mkdir(join(profilesDir, 'p1', 'journal'), { recursive: true })
    const event = buildLevelJournalEvent({
      id: 'l1',
      profileId: 'p1',
      documentId: 'd1',
      documentVersionId: 'v1',
      filedAt: '2026-11-20T06:00:00.000Z',
      framework: 'cefr',
      level: 'B2'
    })
    await writeFile(journalFile, `${JSON.stringify(event)}\n`, 'utf8')
    const before = await readFile(journalFile, 'utf8')

    await store.update('p1', { level: { framework: 'cefr', level: 'B2' } })
    await store.update('p1', { level: { framework: 'cefr', level: 'B1' } })

    expect(await readFile(journalFile, 'utf8')).toBe(before)
  })

  it('keeps the old file when a merged preference breaks the profile rules', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await store.create(draft)
    const before = await readFile(join(profilesDir, 'p1', 'settings.json'), 'utf8')

    // English targets use CEFR; HSK is rejected by the full profile schema.
    await expect(store.update('p1', { level: { framework: 'hsk', level: '4' } })).rejects.toThrow()
    expect(await readFile(join(profilesDir, 'p1', 'settings.json'), 'utf8')).toBe(before)
  })

  it('serializes rapid updates so neither is lost', async () => {
    const { store, profilesDir } = await storeAtTemp()
    await store.create(draft)

    await Promise.all([
      store.update('p1', { name: '林林' }),
      store.update('p1', { uiLanguage: 'ja' })
    ])

    const raw = JSON.parse(
      await readFile(join(profilesDir, 'p1', 'settings.json'), 'utf8')
    ) as Record<string, unknown>
    expect(raw['name']).toBe('林林')
    expect(raw['uiLanguage']).toBe('ja')
  })

  it('defaults Appearance to System in a pointer written before Appearance existed', async () => {
    const { store, pointerFile } = await storeAtTemp(['p1'])
    await store.create(draft)
    // The pre-ADR-0008 shape: no appearance key at all.
    await writeFile(
      pointerFile,
      JSON.stringify({ schemaVersion: 1, activeId: 'p1', order: ['p1'] }),
      'utf8'
    )

    expect((await store.list()).appearance).toBe('system')
    expect(await store.getAppearance()).toBe('system')
  })

  it('persists a manual Appearance across a restart and later pointer writes', async () => {
    const { dir, pointerFile, newId } = await storeAtTemp(['p1', 'p2'])
    const first = createProfileStore(join(dir, 'profiles'), pointerFile, { newId })
    await first.create(draft)

    await expect(first.setAppearance('night')).resolves.toBe('night')
    expect((await first.list()).appearance).toBe('night')

    const restarted = createProfileStore(join(dir, 'profiles'), pointerFile, {
      newId: () => 'p2'
    })
    await restarted.create(secondDraft)
    await restarted.setActive('p1')

    expect(await restarted.getAppearance()).toBe('night')
    const raw = JSON.parse(await readFile(pointerFile, 'utf8')) as Record<string, unknown>
    expect(raw['appearance']).toBe('night')
    expect(raw['activeId']).toBe('p1')
  })

  it('resolves an invalid stored Appearance to System without losing the active profile', async () => {
    const { store, pointerFile } = await storeAtTemp(['p1'])
    await store.create(draft)
    await writeFile(
      pointerFile,
      JSON.stringify({ schemaVersion: 1, activeId: 'p1', order: ['p1'], appearance: 'dark' }),
      'utf8'
    )

    const list = await store.list()
    expect(list.appearance).toBe('system')
    expect(list.activeId).toBe('p1')
  })
})
