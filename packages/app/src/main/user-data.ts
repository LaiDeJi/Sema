import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'

/** Earlier builds stored userData under the package name, `@sema/app`. */
const LEGACY_SEGMENTS = ['@sema', 'app'] as const

/** Everything Sema writes under userData; Chromium caches are rebuilt freely. */
const DATA_ENTRIES = [
  'profiles',
  'profiles.json',
  'connections.json',
  'connection-secrets.json',
  'index.db',
  'logs'
] as const

/**
 * Electron derives `userData` from the app name, which used to be the package
 * name (`@sema/app`) before `productName: Sema` was set. Moves the real data
 * (profiles, journal, connections, secrets, logs, index) from the legacy
 * folder into the current one on first launch.
 *
 * Electron creates the target folder for its Chromium caches before this runs,
 * so entries move one by one instead of renaming the folder, and nothing that
 * already exists at the target is ever overwritten.
 */
export function migrateLegacyUserData(appData: string, target: string): void {
  const legacy = join(appData, ...LEGACY_SEGMENTS)
  if (legacy === target || !existsSync(legacy)) return
  mkdirSync(target, { recursive: true })

  let moved = 0
  for (const entry of DATA_ENTRIES) {
    const from = join(legacy, entry)
    const to = join(target, entry)
    if (!existsSync(from) || existsSync(to)) continue
    try {
      renameSync(from, to)
      moved += 1
    } catch (error) {
      console.error('[sema] could not move legacy userData entry', from, to, error)
    }
  }

  if (moved > 0) console.info(`[sema] moved ${moved} legacy userData entries into ${target}`)
}
