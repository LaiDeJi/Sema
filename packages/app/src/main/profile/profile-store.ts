import { randomUUID } from 'node:crypto'
import { readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  AppearanceSchema,
  DEFAULT_APPEARANCE,
  LevelRefSchema,
  PROFILE_SCHEMA_VERSION,
  ProfileDraftSchema,
  ProfileSettingsSchema,
  ProfileUpdateChangesSchema,
  type Appearance,
  type ProfileDraft,
  type ProfileSettings,
  type ProfileUpdateChanges
} from '@sema/shared'
import { writeFileAtomic } from '../connection/atomic-write'

/**
 * One `profiles/<id>/settings.json` per profile, plus one app-level
 * `userData/profiles.json` pointer:
 *
 *     { schemaVersion: 1, activeId: string | null, order: string[], appearance }
 *
 * `order` keeps the popover list stable across restarts without adding a
 * timestamp to the profile contract. `appearance` is the app-wide Paper
 * choice (ADR-0008); a pointer predating it has no key and reads as System.
 * There is no second settings store: the list always comes from scanning the
 * profile directory.
 */
export interface ProfileStoreList {
  activeId: string | null
  profiles: ProfileSettings[]
  appearance: Appearance
  warnings: string[]
}

export interface ProfileStore {
  list(): Promise<ProfileStoreList>
  create(draft: ProfileDraft): Promise<ProfileSettings>
  setActive(id: string): Promise<ProfileSettings>
  /** Partial preference update; language pair and provider data are not writable. */
  update(id: string, changes: ProfileUpdateChanges): Promise<ProfileSettings>
  /** The app-wide Appearance choice, without scanning the profile directory. */
  getAppearance(): Promise<Appearance>
  /** Persists the app-wide Appearance choice to the pointer record. */
  setAppearance(appearance: Appearance): Promise<Appearance>
}

export interface ProfileStoreOptions {
  newId?: () => string
  onWarning?: (message: string) => void
}

interface ProfilePointer {
  schemaVersion: typeof PROFILE_SCHEMA_VERSION
  activeId: string | null
  order: string[]
  appearance: Appearance
}

const POINTER_KEYS = new Set(['schemaVersion', 'activeId', 'order', 'appearance'])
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

function emptyPointer(): ProfilePointer {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    activeId: null,
    order: [],
    appearance: DEFAULT_APPEARANCE
  }
}

/**
 * The stored Appearance, parsed once. Missing is a silent System (records
 * predating ADR-0008); present-but-invalid is reported by the caller. Either
 * way the choice resolves to System instead of discarding the whole pointer:
 * the choice is a preference, not identity.
 */
function storedAppearance(raw: Record<string, unknown>): {
  appearance: Appearance
  invalid: boolean
} {
  const parsed = AppearanceSchema.safeParse(raw['appearance'])
  if (parsed.success) return { appearance: parsed.data, invalid: false }
  return { appearance: DEFAULT_APPEARANCE, invalid: 'appearance' in raw }
}

function parsePointer(raw: unknown, appearance: Appearance): ProfilePointer | null {
  if (!isRecord(raw)) return null
  if (raw['schemaVersion'] !== PROFILE_SCHEMA_VERSION) return null
  const activeId = raw['activeId']
  const order = raw['order']
  if (activeId !== null && typeof activeId !== 'string') return null
  if (!Array.isArray(order) || !order.every((id) => typeof id === 'string')) return null
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    activeId,
    order,
    appearance
  }
}

export function createProfileStore(
  profilesDir: string,
  pointerFile: string,
  options: ProfileStoreOptions = {}
): ProfileStore {
  const newId = options.newId ?? (() => randomUUID())
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))
  /**
   * Writes arrive one at a time and must not race: each task re-reads fresh
   * state inside the queue and writes atomically, so two in flight cannot
   * lose the first. One promise chain serializes preference saves and every
   * pointer write (create, set-active, appearance).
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
        return emptyPointer()
      }
      const warning = 'profiles.json: unreadable file, active profile falls back to the first'
      warnings.push(warning)
      onWarning(warning)
      return emptyPointer()
    }

    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      const warning = 'profiles.json: unreadable JSON, active profile falls back to the first'
      warnings.push(warning)
      onWarning(warning)
      return emptyPointer()
    }

    let pointerAppearance: Appearance = DEFAULT_APPEARANCE
    if (isRecord(raw)) {
      for (const key of Object.keys(raw)) {
        if (!POINTER_KEYS.has(key)) {
          const warning = `profiles.json: dropped unknown key "${key}"`
          warnings.push(warning)
          onWarning(warning)
        }
      }
      const stored = storedAppearance(raw)
      pointerAppearance = stored.appearance
      if (stored.invalid) {
        const warning = 'profiles.json: invalid appearance, falls back to System'
        warnings.push(warning)
        onWarning(warning)
      }
    }

    const pointer = parsePointer(raw, pointerAppearance)
    if (!pointer) {
      const warning = 'profiles.json: invalid shape, active profile falls back to the first'
      warnings.push(warning)
      onWarning(warning)
      return emptyPointer()
    }
    return pointer
  }

  async function writePointer(fields: Omit<ProfilePointer, 'schemaVersion'>): Promise<void> {
    const pointer: ProfilePointer = { schemaVersion: PROFILE_SCHEMA_VERSION, ...fields }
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
      appearance: pointer.appearance,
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
        // Serialized with appearance writes: the pointer is re-read inside
        // the queue, so neither write can resurrect the other's stale fields.
        await enqueueUpdate(async () => {
          const current = await list()
          const order = current.profiles
            .map((entry) => entry.id)
            .filter((existing) => existing !== id)
          await writePointer({
            order: [...order, id],
            activeId: id,
            appearance: current.appearance
          })
        })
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

      // Same queue as appearance writes, re-reading inside it (see create).
      await enqueueUpdate(async () => {
        const fresh = await list()
        await writePointer({
          order: fresh.profiles.map((entry) => entry.id),
          activeId: id,
          appearance: fresh.appearance
        })
      })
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
    },

    async getAppearance() {
      return (await readPointer([])).appearance
    },

    async setAppearance(appearance) {
      // The IPC handler parses at the boundary; the store trusts the type.
      // Serialized with every other pointer write, re-reading inside the
      // queue so a create/set-active in flight cannot drop the choice.
      return enqueueUpdate(async () => {
        const pointer = await readPointer([])
        await writePointer({
          order: pointer.order,
          activeId: pointer.activeId,
          appearance
        })
        return appearance
      })
    }
  }
}
