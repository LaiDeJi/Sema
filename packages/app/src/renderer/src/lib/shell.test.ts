import { describe, expect, it } from 'vitest'
import type { ConnectionView, ProfileSettings } from '@sema/shared'
import {
  closeSettings,
  INITIAL_NAVIGATION,
  SURFACE_DEFINITIONS,
  connectionFocusForFailure,
  isSurfaceId,
  navigateTo,
  openConnectionSettings,
  openDrills,
  openSettingsSection,
  settingsSectionId
} from './shell'
import {
  formatJournalBadge,
  profileInitials,
  profileSubline,
  providerSummary,
  selectActiveProfile,
  upsertProfile
} from './shell-display'

const lin: ProfileSettings = {
  schemaVersion: 1,
  id: 'p-lin',
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: []
}

const sato: ProfileSettings = {
  schemaVersion: 1,
  id: 'p-sato',
  name: '佐藤',
  l1: 'ja',
  targetLanguage: 'zh-Hans',
  uiLanguage: 'ja',
  level: { framework: 'hsk', level: '4' },
  scenarios: []
}

const connection: ConnectionView = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com',
  resolvedBaseUrl: null,
  modelId: 'deepseek-chat',
  verifiedAt: '2026-11-21T08:00:00.000Z',
  verified: true,
  requiresKey: true,
  hasKey: true
}

describe('surface registry', () => {
  it('lists the five rail surfaces in the settled order', () => {
    expect(SURFACE_DEFINITIONS.map((surface) => surface.id)).toEqual([
      'writing',
      'history',
      'journal',
      'drills',
      'topics'
    ])
  })

  it('recognises surface ids and rejects anything else', () => {
    expect(isSurfaceId('journal')).toBe(true)
    expect(isSurfaceId('documents')).toBe(false)
  })
})

describe('shell navigation', () => {
  it('starts on writing with the settings window closed', () => {
    expect(INITIAL_NAVIGATION).toEqual({
      surface: 'writing',
      settingsOpen: false,
      settingsSection: null,
      settingsRequest: 0,
      connectionFocus: null,
      drillIntent: null,
      drillRequest: 0,
      surfaceFocusRequest: 0
    })
  })

  it('requests editor focus only for an explicit navigation to writing', () => {
    const first = navigateTo(INITIAL_NAVIGATION, 'writing')
    expect(first.surfaceFocusRequest).toBe(1)

    const second = navigateTo(first, 'writing')
    expect(second.surfaceFocusRequest).toBe(2)

    expect(navigateTo(second, 'history').surfaceFocusRequest).toBe(0)
    expect(navigateTo(second, 'writing', { focus: false }).surfaceFocusRequest).toBe(0)
  })

  it('closes the settings window when the rail navigates', () => {
    const opened = openSettingsSection(INITIAL_NAVIGATION, 'connection')
    const next = navigateTo(opened, 'journal')

    expect(next).toEqual({
      surface: 'journal',
      settingsOpen: false,
      settingsSection: null,
      settingsRequest: 1,
      connectionFocus: null,
      drillIntent: null,
      drillRequest: 0,
      surfaceFocusRequest: 0
    })
  })

  it('marks every deep link as a new settings request over the same surface', () => {
    const first = openSettingsSection(INITIAL_NAVIGATION, 'connection')
    const second = openSettingsSection(first, 'connection')

    expect(first.settingsSection).toBe('connection')
    expect(second).toEqual({
      surface: 'writing',
      settingsOpen: true,
      settingsSection: 'connection',
      settingsRequest: 2,
      connectionFocus: null,
      drillIntent: null,
      drillRequest: 0,
      surfaceFocusRequest: 0
    })
  })

  it('closes settings without disturbing the surface underneath', () => {
    const opened = openSettingsSection(navigateTo(INITIAL_NAVIGATION, 'history'), 'logs')
    const closed = closeSettings(opened)

    expect(closed).toEqual({
      surface: 'history',
      settingsOpen: false,
      settingsSection: null,
      settingsRequest: 1,
      connectionFocus: null,
      drillIntent: null,
      drillRequest: 0,
      surfaceFocusRequest: 0
    })
  })

  it('carries the failure focus into the connection section', () => {
    const opened = openConnectionSettings(INITIAL_NAVIGATION, 'key')

    expect(opened).toEqual({
      surface: 'writing',
      settingsOpen: true,
      settingsSection: 'connection',
      settingsRequest: 1,
      connectionFocus: 'key',
      drillIntent: null,
      drillRequest: 0,
      surfaceFocusRequest: 0
    })
  })

  it('maps a failure kind to key, model, or 测试连接 focus', () => {
    expect(connectionFocusForFailure('auth')).toBe('key')
    expect(connectionFocusForFailure('model')).toBe('model')
    for (const kind of ['network', 'rate', 'server', 'timeout', 'invalid'] as const) {
      expect(connectionFocusForFailure(kind)).toBe('test')
    }
  })

  it('hands a drill intent to the drills surface and clears it on a rail click', () => {
    const opened = openDrills(INITIAL_NAVIGATION, { mode: 'pick', category: '时态' })
    expect(opened).toEqual({
      surface: 'drills',
      settingsOpen: false,
      settingsSection: null,
      settingsRequest: 0,
      connectionFocus: null,
      drillIntent: { mode: 'pick', category: '时态' },
      drillRequest: 1,
      surfaceFocusRequest: 0
    })

    const next = navigateTo(opened, 'journal')
    expect(next).toEqual({
      surface: 'journal',
      settingsOpen: false,
      settingsSection: null,
      settingsRequest: 0,
      connectionFocus: null,
      drillIntent: null,
      drillRequest: 1,
      surfaceFocusRequest: 0
    })
  })

  it('names the settings section anchors #27 scrolls to', () => {
    expect(settingsSectionId('profile')).toBe('settings-profile')
    expect(settingsSectionId('connection')).toBe('settings-connection')
    expect(settingsSectionId('logs')).toBe('settings-logs')
  })
})

describe('journal badge', () => {
  it('renders zero before the journal exists', () => {
    expect(formatJournalBadge(0)).toBe('0')
  })

  it('renders the all-time count and never a negative number', () => {
    expect(formatJournalBadge(42)).toBe('42')
    expect(formatJournalBadge(-3)).toBe('0')
    expect(formatJournalBadge(Number.NaN)).toBe('0')
  })
})

describe('profile display', () => {
  it('uses one CJK character as the avatar initial', () => {
    expect(profileInitials('林')).toBe('林')
    expect(profileInitials('佐藤 花子')).toBe('佐')
  })

  it('uses up to two Latin initials', () => {
    expect(profileInitials('Lin Wei')).toBe('LW')
    expect(profileInitials('  lin  ')).toBe('L')
  })

  it('falls back to a placeholder for an empty name', () => {
    expect(profileInitials('   ')).toBe('?')
  })

  it('renders the L1 → L2 and framework-scoped level line', () => {
    expect(profileSubline(lin)).toBe('简体中文 → English · B1')
    expect(profileSubline(sato)).toBe('日本語 → 简体中文 · HSK 4')
  })

  it('selects the persisted active profile and falls back to the first', () => {
    expect(selectActiveProfile({ activeId: 'p-sato', profiles: [lin, sato] })?.id).toBe('p-sato')
    expect(selectActiveProfile({ activeId: 'gone', profiles: [lin, sato] })?.id).toBe('p-lin')
    expect(selectActiveProfile({ activeId: null, profiles: [] })).toBeNull()
  })

  it('replaces a profile in place and appends a new one', () => {
    const renamed = { ...lin, name: '小林' }
    expect(upsertProfile([lin, sato], renamed).map((profile) => profile.name)).toEqual([
      '小林',
      '佐藤'
    ])
    expect(upsertProfile([lin], sato).map((profile) => profile.id)).toEqual(['p-lin', 'p-sato'])
  })
})

describe('provider state', () => {
  it('reports a stored verification stamp as verified', () => {
    expect(providerSummary(connection)).toEqual({ name: 'DeepSeek', verified: true })
  })

  it('reports a missing stamp as unverified', () => {
    expect(providerSummary({ ...connection, verifiedAt: null })).toEqual({
      name: 'DeepSeek',
      verified: false
    })
  })

  it('has no provider line before a connection exists', () => {
    expect(providerSummary(null)).toBeNull()
  })
})
