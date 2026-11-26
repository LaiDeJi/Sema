/**
 * The shell's surface registry: every rail destination is named here once
 * instead of in five scattered conditionals.
 */
import type { RunFailureKind } from '@sema/shared'

export const SURFACE_IDS = ['writing', 'history', 'journal', 'drills', 'topics'] as const
export type SurfaceId = (typeof SURFACE_IDS)[number]

export interface SurfaceDefinition {
  id: SurfaceId
  /** Locale key for the rail item and the surface's page title. */
  labelKey: string
}

export const SURFACE_DEFINITIONS: readonly SurfaceDefinition[] = [
  { id: 'writing', labelKey: 'shell.navWriting' },
  { id: 'history', labelKey: 'shell.navHistory' },
  { id: 'journal', labelKey: 'shell.navJournal' },
  { id: 'drills', labelKey: 'shell.navDrills' },
  { id: 'topics', labelKey: 'shell.navTopics' }
]

export function isSurfaceId(value: string): value is SurfaceId {
  return (SURFACE_IDS as readonly string[]).includes(value)
}

/** The settings page's sections; `模型与连接…` deep-links to `connection`. */
export const SETTINGS_SECTIONS = ['profile', 'connection', 'logs'] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

/** What `检查连接` asks the connection section to focus. */
export const CONNECTION_FOCUS_TARGETS = ['key', 'model', 'test'] as const
export type ConnectionFocus = (typeof CONNECTION_FOCUS_TARGETS)[number]

/** 401 opens the key field, 404 the model field, every other failure 测试连接. */
export function connectionFocusForFailure(kind: RunFailureKind): ConnectionFocus {
  if (kind === 'auth') return 'key'
  if (kind === 'model') return 'model'
  return 'test'
}

/** How the journal hands off: the header's 常错优先 or a row's 自己挑 + category. */
export type DrillStartMode = 'weak-first' | 'pick'

export interface DrillIntent {
  mode: DrillStartMode
  /** Only for `pick`: the journal row's exact trimmed category. */
  category?: string
}

export interface ShellNavigation {
  surface: SurfaceId
  /** Settings is an in-app window over the current surface, not a rail page. */
  settingsOpen: boolean
  /** The window's active section. */
  settingsSection: SettingsSection | null
  /** Increments on every deep link so a repeat request still focuses. */
  settingsRequest: number
  /** #30's `检查连接` target inside the connection section; null for a plain landing. */
  connectionFocus: ConnectionFocus | null
  /** Pending drill scope for #24; the journal never passes range or search. */
  drillIntent: DrillIntent | null
  /** Increments on every handoff so a repeat request still starts fresh. */
  drillRequest: number
  /** Increments on an explicit navigation to Writing; zero elsewhere. */
  surfaceFocusRequest: number
}

export const INITIAL_NAVIGATION: ShellNavigation = {
  surface: 'writing',
  settingsOpen: false,
  settingsSection: null,
  settingsRequest: 0,
  connectionFocus: null,
  drillIntent: null,
  drillRequest: 0,
  surfaceFocusRequest: 0
}

/** DOM anchors on the Settings page; #27 keeps the section contents. */
export function settingsSectionId(section: SettingsSection): string {
  return `settings-${section}`
}

/**
 * A rail click: open the surface at its top, dropping any pending deep link.
 * Writing requests the editor only when the user explicitly navigated there;
 * handoffs that already own focus pass `{ focus: false }`.
 */
export function navigateTo(
  state: ShellNavigation,
  surface: SurfaceId,
  options: { focus?: boolean } = {}
): ShellNavigation {
  return {
    ...state,
    surface,
    settingsOpen: false,
    settingsSection: null,
    connectionFocus: null,
    drillIntent: null,
    surfaceFocusRequest:
      surface === 'writing' && options.focus !== false ? state.surfaceFocusRequest + 1 : 0
  }
}

/** `开始专项练习` / `练这一类`: one drill scope, never the journal's range or search. */
export function openDrills(state: ShellNavigation, intent: DrillIntent): ShellNavigation {
  return {
    ...navigateTo(state, 'drills'),
    drillIntent: intent,
    drillRequest: state.drillRequest + 1
  }
}

/** `模型与连接…` / `设置…`: open the window at one section over this surface. */
export function openSettingsSection(
  state: ShellNavigation,
  section: SettingsSection
): ShellNavigation {
  return {
    ...state,
    settingsOpen: true,
    settingsSection: section,
    settingsRequest: state.settingsRequest + 1,
    connectionFocus: null
  }
}

/** Close the Settings window without changing the surface underneath it. */
export function closeSettings(state: ShellNavigation): ShellNavigation {
  return {
    ...state,
    settingsOpen: false,
    settingsSection: null,
    connectionFocus: null
  }
}

/**
 * `检查连接`: open Settings › 模型与连接 and focus the field that can repair
 * the failure. Every request increments the token, so a second 401 still
 * refocuses the key field.
 */
export function openConnectionSettings(
  state: ShellNavigation,
  focus: ConnectionFocus
): ShellNavigation {
  return {
    ...openSettingsSection(state, 'connection'),
    connectionFocus: focus
  }
}
