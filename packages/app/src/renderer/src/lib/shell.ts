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

export interface ShellNavigation {
  surface: SurfaceId
  /** Pending section for #27's Settings page; consumed once scrolled to. */
  settingsSection: SettingsSection | null
  /** Increments on every deep link so a repeat request still scrolls. */
  settingsRequest: number
}

export const INITIAL_NAVIGATION: ShellNavigation = {
  surface: 'writing',
  settingsSection: null,
  settingsRequest: 0
}

/** DOM anchors on the Settings page; #27 keeps the section contents. */
export function settingsSectionId(section: SettingsSection): string {
  return `settings-${section}`
}

/** A rail click: open the surface at its top, dropping any pending deep link. */
export function navigateTo(state: ShellNavigation, surface: SurfaceId): ShellNavigation {
  return { ...state, surface, settingsSection: null }
}

/** `模型与连接…`: open Settings at one section and flag a fresh request. */
export function openSettingsSection(
  state: ShellNavigation,
  section: SettingsSection
): ShellNavigation {
  return {
    surface: 'settings',
    settingsSection: section,
    settingsRequest: state.settingsRequest + 1
  }
}
