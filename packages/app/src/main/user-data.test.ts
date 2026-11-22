import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { migrateLegacyUserData } from './user-data'

const tempDirs: string[] = []

async function makeAppData(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'sema-user-data-'))
  tempDirs.push(dir)
  return dir
}

/** Seeds the legacy `@sema/app` folder the way real builds left it. */
async function seedLegacy(appData: string): Promise<string> {
  const legacy = join(appData, '@sema', 'app')
  await mkdir(join(legacy, 'profiles', 'p1'), { recursive: true })
  await mkdir(join(legacy, 'logs'), { recursive: true })
  await writeFile(join(legacy, 'profiles', 'p1', 'settings.json'), '{"target":"en"}')
  await writeFile(join(legacy, 'profiles.json'), '{"active":"p1"}')
  await writeFile(join(legacy, 'connections.json'), '{"connection":null}')
  await writeFile(join(legacy, 'connection-secrets.json'), '{"cipher":"abc"}')
  await writeFile(join(legacy, 'logs', 'llm-calls.jsonl'), '{"ok":true}\n')
  // Chromium-style cache junk that should stay behind.
  await mkdir(join(legacy, 'Cache'), { recursive: true })
  return legacy
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('migrateLegacyUserData', () => {
  it('moves the data entries into a freshly created Sema folder', async () => {
    const appData = await makeAppData()
    const legacy = await seedLegacy(appData)
    const target = join(appData, 'Sema')

    migrateLegacyUserData(appData, target)

    const settings = await readFile(join(target, 'profiles', 'p1', 'settings.json'), 'utf8')
    expect(settings).toBe('{"target":"en"}')
    expect(existsSync(join(target, 'profiles.json'))).toBe(true)
    expect(existsSync(join(target, 'connections.json'))).toBe(true)
    expect(existsSync(join(target, 'connection-secrets.json'))).toBe(true)
    expect(existsSync(join(target, 'logs', 'llm-calls.jsonl'))).toBe(true)
    expect(existsSync(join(legacy, 'profiles.json'))).toBe(false)
  })

  it('moves into a target Electron already created, leaving caches alone', async () => {
    const appData = await makeAppData()
    await seedLegacy(appData)
    const target = join(appData, 'Sema')
    await mkdir(join(target, 'Cache'), { recursive: true })
    await writeFile(join(target, 'Cache', 'junk'), 'cache')

    migrateLegacyUserData(appData, target)

    expect(existsSync(join(target, 'profiles.json'))).toBe(true)
    expect(await readFile(join(target, 'Cache', 'junk'), 'utf8')).toBe('cache')
  })

  it('never overwrites data that already exists at the target', async () => {
    const appData = await makeAppData()
    await seedLegacy(appData)
    const target = join(appData, 'Sema')
    await mkdir(target, { recursive: true })
    await writeFile(join(target, 'profiles.json'), '{"active":"fresh"}')

    migrateLegacyUserData(appData, target)

    expect(await readFile(join(target, 'profiles.json'), 'utf8')).toBe('{"active":"fresh"}')
  })

  it('does nothing when there is no legacy folder', async () => {
    const appData = await makeAppData()
    const target = join(appData, 'Sema')

    migrateLegacyUserData(appData, target)

    expect(existsSync(target)).toBe(false)
  })
})
