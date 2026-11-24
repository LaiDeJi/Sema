import { randomUUID } from 'node:crypto'
import { readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  LevelRefSchema,
  PROFILE_SCHEMA_VERSION,
  ProfileDraftSchema,
  ProfileSettingsSchema,
  ProfileUpdateChangesSchema,
  type ProfileDraft,
  type ProfileSettings,
  type ProfileUpdateChanges
} from '@sema/shared'
import { writeFileAtomic } from '../connection/atomic-write'

/**
 * One `profiles/<id>/settings.json` per profile, plus one app-level
 * `userData/profiles.json` pointer:
 *
 *     { schemaVersion: 1, activeId: string | null, order: string[] }
 *
 * `order` keeps the popover list stable across restarts without adding a
 * timestamp to the profile contract. There is no second settings store: the
 * list always comes from scanning the profile directory.
 */
export interface ProfileStoreList {
  activeId: string | null
  profiles: ProfileSettings[]
  warnings: string[]
}

export interface ProfileStore {
  list(): Promise<ProfileStoreList>
  create(draft: ProfileDraft): Promise<ProfileSettings>
  setActive(id: string): Promise<ProfileSettings>
  /** Partial preference update; language pair and provider data are not writable. */
  update(id: string, changes: ProfileUpdateChanges): Promise<ProfileSettings>
}

export interface ProfileStoreOptions {
  newId?: () => string
  onWarning?: (message: string) => void
}

interface ProfilePointer {
  schemaVersion: typeof PROFILE_SCHEMA_VERSION
  activeId: string | null
  order: string[]
}

const POINTER_KEYS = new Set(['schemaVersion', 'activeId', 'order'])
/** Derived from the schemas so later fields (#27's dismissal) are not dropped. */
const LEVEL_KEYS = new Set(Object.keys(LevelRefSchema.shape))
const PROFILE_KEYS = new Set(Object.keys(ProfileSettingsSchema.shape))

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Drops unknown keys (including a stale pre-#17 `provider`) with one warning
 * each instead of failing the profile. Nested level keys are cleaned too.
 */
function sanitizeProfile(raw: unknown, label: string): { value: unknown; warnings: string[] } {
  const warnings: string[] = []
  if (!isRecord(raw)) return { value: raw, warnings }

  const value: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(raw)) {
    if (PROFILE_KEYS.has(key)) value[key] = entry
    else warnings.push(`${label}: dropped unknown key "${key}"`)
  }

  if (isRecord(value['level'])) {
    const level: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value['level'])) {
      if (LEVEL_KEYS.has(key)) level[key] = entry
      else warnings.push(`${label}: dropped unknown key "level.${key}"`)
    }
    value['level'] = level
  }

  return { value, warnings }
}

function parsePointer(raw: unknown): ProfilePointer | null {
  if (!isRecord(raw)) return null
  if (raw['schemaVersion'] !== PROFILE_SCHEMA_VERSION) return null
  const activeId = raw['activeId']
  const order = raw['order']
  if (activeId !== null && typeof activeId !== 'string') return null
  if (!Array.isArray(order) || !order.every((id) => typeof id === 'string')) return null
  return { schemaVersion: PROFILE_SCHEMA_VERSION, activeId, order }
}

export function createProfileStore(
  profilesDir: string,
  pointerFile: string,
  options: ProfileStoreOptions = {}
): ProfileStore {
  const newId = options.newId ?? (() => randomUUID())
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))
  /**
   * Preference saves arrive one field at a time and must not race: each update
   * reads the file, merges, and writes atomically, so two in flight would lose
   * the first. One promise chain serializes them.
   */
  let updateQueue: Promise<void> = Promise.resolve()

  function enqueueUpdate<T>(task: () => Promise<T>): Promise<T> {
    const result = updateQueue.then(task)
    updateQueue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  async function readPointer(warnings: string[]): Promise<ProfilePointer> {
    let text: string
    try {
      text = await readFile(pointerFile, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { schemaVersion: PROFILE_SCHEMA_VERSION, activeId: null, order: [] }
      }
      const warning = 'profiles.json: unreadable file, active profile falls back to the first'
      warnings.push(warning)
      onWarning(warning)
      return { schemaVersion: PROFILE_SCHEMA_VERSION, activeId: null, order: [] }
    }

    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      const warning = 'profiles.json: unreadable JSON, active profile falls back to the first'
      warnings.push(warning)
      onWarning(warning)
      return { schemaVersion: PROFILE_SCHEMA_VERSION, activeId: null, order: [] }
    }

    if (isRecord(raw)) {
      for (const key of Object.keys(raw)) {
        if (!POINTER_KEYS.has(key)) {
          const warning = `profiles.json: dropped unknown key "${key}"`
          warnings.push(warning)
          onWarning(warning)
        }
      }
    }

    const pointer = parsePointer(raw)
    if (!pointer) {
      const warning = 'profiles.json: invalid shape, active profile falls back to the first'
      warnings.push(warning)
      onWarning(warning)
      return { schemaVersion: PROFILE_SCHEMA_VERSION, activeId: null, order: [] }
    }
    return pointer
  }

  async function writePointer(order: string[], activeId: string | null): Promise<void> {
    const pointer: ProfilePointer = { schemaVersion: PROFILE_SCHEMA_VERSION, activeId, order }
    await writeFileAtomic(pointerFile, `${JSON.stringify(pointer, null, 2)}\n`)
  }

  async function readProfiles(): Promise<{
    profiles: Map<string, ProfileSettings>
    warnings: string[]
  }> {
    const warnings: string[] = []
    let entries
    try {
      entries = await readdir(profilesDir, { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { profiles: new Map(), warnings }
      }
      throw error
    }

    const profiles = new Map<string, ProfileSettings>()
    const ordered = entries
      .filter((entry) => entry.isDirectory())
      .sort((left, right) => left.name.localeCompare(right.name))

    for (const entry of ordered) {
      const label = `profiles/${entry.name}/settings.json`
      let text: string
      try {
        text = await readFile(join(profilesDir, entry.name, 'settings.json'), 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
        const warning = `${label}: unreadable file, profile skipped`
        warnings.push(warning)
        onWarning(warning)
        continue
      }

      let raw: unknown
      try {
        raw = JSON.parse(text)
      } catch {
        const warning = `${label}: unreadable JSON, profile skipped`
        warnings.push(warning)
        onWarning(warning)
        continue
      }

      const cleaned = sanitizeProfile(raw, label)
      for (const warning of cleaned.warnings) {
        warnings.push(warning)
        onWarning(warning)
      }

      const parsed = ProfileSettingsSchema.safeParse(cleaned.value)
      if (!parsed.success) {
        const warning = `${label}: invalid profile, profile skipped`
        warnings.push(warning)
        onWarning(warning)
        continue
      }
      if (profiles.has(parsed.data.id)) {
        const warning = `${label}: duplicate profile id "${parsed.data.id}", profile skipped`
        warnings.push(warning)
        onWarning(warning)
        continue
      }
      profiles.set(parsed.data.id, parsed.data)
    }

    return { profiles, warnings }
  }

  async function list(): Promise<ProfileStoreList> {
    const { profiles, warnings } = await readProfiles()
    const pointer = await readPointer(warnings)

    const storedOrder = [...new Set(pointer.order.filter((id) => profiles.has(id)))]
    const unlisted = [...profiles.keys()]
      .filter((id) => !storedOrder.includes(id))
      .sort((left, right) => left.localeCompare(right))
    const ids = [...storedOrder, ...unlisted]
    const activeId =
      pointer.activeId && profiles.has(pointer.activeId) ? pointer.activeId : (ids[0] ?? null)

    return {
      activeId,
      profiles: ids.map((id) => profiles.get(id)!).filter(Boolean),
      warnings
    }
  }

  return {
    list,

    async create(draft) {
      const parsed = ProfileDraftSchema.parse(draft)
      const id = newId()
      if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('profile-id-invalid')

      const profile: ProfileSettings = {
        schemaVersion: PROFILE_SCHEMA_VERSION,
        id,
        ...parsed
      }
      const profileDir = join(profilesDir, id)

      try {
        await writeFileAtomic(
          join(profileDir, 'settings.json'),
          `${JSON.stringify(profile, null, 2)}\n`
        )
      } catch (error) {
        await rm(profileDir, { recursive: true, force: true })
        throw error
      }

      try {
        const current = await list()
        const order = current.profiles
          .map((entry) => entry.id)
          .filter((existing) => existing !== id)
        await writePointer([...order, id], id)
      } catch (error) {
        // Creating a profile is one operation: never leave an unlisted profile
        // behind when the active pointer cannot be committed.
        await rm(profileDir, { recursive: true, force: true })
        throw error
      }

      return profile
    },

    async setActive(id) {
      const current = await list()
      const profile = current.profiles.find((entry) => entry.id === id)
      if (!profile) throw new Error('profile-not-found')

      await writePointer(
        current.profiles.map((entry) => entry.id),
        id
      )
      return profile
    },

    async update(id, changes) {
      // Fail fast on forbidden fields before joining the write queue.
      const parsedChanges = ProfileUpdateChangesSchema.parse(changes)

      return enqueueUpdate(async () => {
        const { profiles } = await readProfiles()
        const current = profiles.get(id)
        if (!current) throw new Error('profile-not-found')

        // Merge over the stored profile, then validate the whole thing: the
        // language pair stays fixed and a level must match its framework.
        // `null` clears a resettable preference: the dismissal (重新查看) or the
        // written variety (back to the language default); omitting keeps it.
        // A failed parse throws before the write, so the old file survives.
        const { levelSuggestionDismissal, targetVariety, ...changes } = parsedChanges
        const merged: Record<string, unknown> = { ...current, ...changes }
        if (levelSuggestionDismissal === null) {
          delete merged['levelSuggestionDismissal']
        } else if (levelSuggestionDismissal !== undefined) {
          merged['levelSuggestionDismissal'] = levelSuggestionDismissal
        }
        if (targetVariety === null) {
          delete merged['targetVariety']
        } else if (targetVariety !== undefined) {
          merged['targetVariety'] = targetVariety
        }
        const next = ProfileSettingsSchema.parse(merged)
        await writeFileAtomic(
          join(profilesDir, id, 'settings.json'),
          `${JSON.stringify(next, null, 2)}\n`
        )
        return next
      })
    }
  }
}
