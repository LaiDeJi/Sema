import {
  languageById,
  levelFor,
  type ConnectionView,
  type ProfileList,
  type ProfileSettings
} from '@sema/shared'

/** All-time non-excluded count; zero is the settled pre-journal state (#2/#22). */
export function formatJournalBadge(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0'
  return String(Math.trunc(count))
}

const CJK_INITIAL = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/

/**
 * Avatar initials: one CJK character, otherwise up to two Latin initials.
 * A name is required by the profile schema; the placeholder covers bad data.
 */
export function profileInitials(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'

  const [first = ''] = Array.from(trimmed)
  if (CJK_INITIAL.test(first)) return first

  return trimmed
    .split(/\s+/)
    .map((part) => Array.from(part)[0] ?? '')
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/** `L1 → L2 · level`; endonyms and framework labels are language-neutral. */
export function profileSubline(profile: ProfileSettings): string {
  const level = levelFor(profile.level.framework, profile.level.level)
  return `${languageById(profile.l1).endonym} → ${languageById(profile.targetLanguage).endonym} · ${level.label.en}`
}

/** Active profile with a first-profile fallback, matching the main store. */
export function selectActiveProfile(list: ProfileList): ProfileSettings | null {
  return list.profiles.find((profile) => profile.id === list.activeId) ?? list.profiles[0] ?? null
}

/** Replaces a profile in place, or appends one; the input array is untouched. */
export function upsertProfile(
  profiles: readonly ProfileSettings[],
  profile: ProfileSettings
): ProfileSettings[] {
  const index = profiles.findIndex((entry) => entry.id === profile.id)
  if (index === -1) return [...profiles, profile]
  return profiles.map((entry) => (entry.id === profile.id ? profile : entry))
}

export interface ProviderSummary {
  name: string
  verified: boolean
}

/** The rail foot card's provider line: stored name + `verifiedAt` stamp only. */
export function providerSummary(connection: ConnectionView | null): ProviderSummary | null {
  if (!connection) return null
  return { name: connection.name, verified: connection.verifiedAt !== null }
}
