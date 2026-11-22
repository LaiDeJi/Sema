import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionView, ProfileSettings } from '@sema/shared'
import type { ConnectionFocus, SettingsSection } from '../../lib/shell'
import { settingsSectionId } from '../../lib/shell'
import { PageHeader, PageSurface } from '../shell/page-shell'
import { ConnectionSettingsSection } from './connection-settings'
import { LogsSettingsSection } from './logs-settings'
import { ProfileSettingsSection } from './profile-settings'

export interface SettingsPageProps {
  profile: ProfileSettings
  connection: ConnectionView | null
  /** `模型与连接…` deep link; #27 consumes the section it names. */
  pendingSection: SettingsSection | null
  /** #30's `检查连接` target inside that section. */
  connectionFocus: ConnectionFocus | null
  /** The one-shot focus is consumed, so a remount does not repeat it. */
  onConnectionFocusConsumed: () => void
  settingsRequest: number
  /** The shell's active profile and rail card follow a successful preference write. */
  onProfileUpdated: (profile: ProfileSettings) => void
  /** `＋新建档案…`: App returns to this Settings surface when the flow finishes. */
  onAddProfile: () => void
  /** `测试连接` and a successful save keep the rail dot and this page in sync. */
  onConnectionChanged: (connection: ConnectionView) => void
  /** Unsaved connection edits guard rail and add-profile navigation. */
  onConnectionDirtyChange: (dirty: boolean) => void
}

/**
 * Settings is the documented exception to the page-header primary action:
 * preferences save inline and the connection form (later, #30) owns its own
 * save. One ~720px column, sections 当前档案 · 模型与连接 · 日志.
 */
export function SettingsPage({
  profile,
  connection,
  pendingSection,
  connectionFocus,
  onConnectionFocusConsumed,
  settingsRequest,
  onProfileUpdated,
  onAddProfile,
  onConnectionChanged,
  onConnectionDirtyChange
}: SettingsPageProps): JSX.Element {
  const { t } = useTranslation()
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    if (!pendingSection) return
    const target = document.getElementById(settingsSectionId(pendingSection))
    if (!target) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [pendingSection, settingsRequest])

  useEffect(() => {
    let active = true
    window.sema
      .appInfo()
      .then((info) => {
        if (active) setVersion(info.version)
      })
      .catch(() => {
        // The footer's local-data line stands on its own without a version.
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <PageSurface>
      <PageHeader title={t('shell.navSettings')} sub={t('settings.sub')} />

      <ProfileSettingsSection
        profile={profile}
        onProfileUpdated={onProfileUpdated}
        onAddProfile={onAddProfile}
      />
      <ConnectionSettingsSection
        connection={connection}
        focus={connectionFocus}
        request={settingsRequest}
        onFocusConsumed={onConnectionFocusConsumed}
        onConnectionChanged={onConnectionChanged}
        onDirtyChange={onConnectionDirtyChange}
      />
      <LogsSettingsSection />

      <footer className="mt-10 border-t border-line pt-4 text-[10.5px] leading-[1.65] text-ink-3">
        Sema{version ? ` ${version}` : ''} · {t('settings.footer')}
      </footer>
    </PageSurface>
  )
}
