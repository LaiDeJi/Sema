/**
 * The shell's surface registry. #19 wires the writing/document entry, #22 the
 * journal count, #27 the settings sections; every rail destination is named
 * here once instead of in five scattered conditionals.
 */
export const SURFACE_IDS = ['writing', 'journal', 'drills', 'topics', 'settings'] as const
export type SurfaceId = (typeof SURFACE_IDS)[number]

export interface SurfaceDefinition {
  id: SurfaceId
  /** Locale key for the rail item and the surface's page title. */
  labelKey: string
}

export const SURFACE_DEFINITIONS: readonly SurfaceDefinition[] = [
  { id: 'writing', labelKey: 'shell.navWriting' },
  { id: 'journal', labelKey: 'shell.navJournal' },
  { id: 'drills', labelKey: 'shell.navDrills' },
  { id: 'topics', labelKey: 'shell.navTopics' },
  { id: 'settings', labelKey: 'shell.navSettings' }
]

export function isSurfaceId(value: string): value is SurfaceId {
  return (SURFACE_IDS as readonly string[]).includes(value)
}

/** The settings page's sections; `模型与连接…` deep-links to `connection`. */
export const SETTINGS_SECTIONS = ['profile', 'connection', 'logs'] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

/** How the journal hands off: the header's 常错优先 or a row's 自己挑 + category. */
export type DrillStartMode = 'weak-first' | 'pick'

export interface DrillIntent {
  mode: DrillStartMode
  /** Only for `pick`: the journal row's exact trimmed category. */
  category?: string
}

export interface ShellNavigation {
  surface: SurfaceId
  /** Pending section for #27's Settings page; consumed once scrolled to. */
  settingsSection: SettingsSection | null
  /** Increments on every deep link so a repeat request still scrolls. */
  settingsRequest: number
  /** Pending drill scope for #24; the journal never passes range or search. */
  drillIntent: DrillIntent | null
  /** Increments on every handoff so a repeat request still starts fresh. */
  drillRequest: number
}

export const INITIAL_NAVIGATION: ShellNavigation = {
  surface: 'writing',
  settingsSection: null,
  settingsRequest: 0,
  drillIntent: null,
  drillRequest: 0
}

/** DOM anchors on the Settings page; #27 keeps the section contents. */
export function settingsSectionId(section: SettingsSection): string {
  return `settings-${section}`
}

/** A rail click: open the surface at its top, dropping any pending deep link. */
export function navigateTo(state: ShellNavigation, surface: SurfaceId): ShellNavigation {
  return { ...state, surface, settingsSection: null, drillIntent: null }
}

/** `开始专项练习` / `练这一类`: one drill scope, never the journal's range or search. */
export function openDrills(state: ShellNavigation, intent: DrillIntent): ShellNavigation {
  return {
    ...navigateTo(state, 'drills'),
    drillIntent: intent,
    drillRequest: state.drillRequest + 1
  }
}

/** `模型与连接…`: open Settings at one section and flag a fresh request. */
export function openSettingsSection(
  state: ShellNavigation,
  section: SettingsSection
): ShellNavigation {
  return {
    ...navigateTo(state, 'settings'),
    settingsSection: section,
    settingsRequest: state.settingsRequest + 1
  }
}
