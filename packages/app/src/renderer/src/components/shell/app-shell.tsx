import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Appearance, ConnectionView, ProfileSettings, RunFailureKind } from '@sema/shared'
import { hasRailCollapsePreference, persistRailCollapsed, readRailCollapsed } from '../../lib/rail'
import {
  RUN_NOTICE_ACTION_KEYS,
  RUN_NOTICE_BODY_KEYS,
  RUN_NOTICE_TITLE_KEYS,
  type RunNotice
} from '../../lib/run-notices'
import type { DrillIntent, ShellNavigation, SurfaceId } from '../../lib/shell'
import type { ModelTextHandoff, TopicHandoff } from '../../lib/topics'
import { SettingsWindow } from '../settings/settings-page'
import { Rail } from './rail'
import { SurfaceView } from './surface-view'
import { WindowFrame } from './window-frame'

export interface AppShellProps {
  profile: ProfileSettings
  profiles: readonly ProfileSettings[]
  connection: ConnectionView | null
  navigation: ShellNavigation
  /** One-time handoff toast: 档案已保存 · 全部保存在本机. */
  toast: boolean
  /** All-time non-excluded count; matches the journal page header. */
  journalCount?: number
  /** `用这篇`: App-level pending handoff for #26's prefilled panel. */
  pendingTopic: TopicHandoff | null
  /** A history row's pick; the studio opens it once it mounts. */
  pendingDocumentId: string | null
  /** Topics' `范文` handoff for the studio's Model text tab (ADR-0011). */
  pendingModel?: ModelTextHandoff | null
  onModelHandoffHandled?: () => void
  /** Topics' `自拟题目` request; the studio opens the extended panel. */
  pendingOwnTopic?: boolean
  onOwnTopicHandled?: () => void
  onOpenModelText?: (handoff: ModelTextHandoff) => void
  onOwnTopic?: () => void
  onNavigate: (surface: SurfaceId) => void
  onUseTopic: (handoff: TopicHandoff) => void
  /** #26 calls this once it has opened the prefilled panel. */
  onTopicHandoffHandled: () => void
  /** A history row's pick; navigates to writing with that document pending. */
  onOpenDocument: (documentId: string) => void
  /** The studio calls this once it has opened the pending document. */
  onDocumentHandoffHandled: () => void
  /** Journal handoffs: 常错优先 or 自己挑 + category (#24). */
  onStartDrills: (intent: DrillIntent) => void
  onProfileSwitched: (profile: ProfileSettings) => void
  onProfileUpdated: (profile: ProfileSettings) => void
  /** The app-wide Appearance choice (ADR-0008); App owns its persistence. */
  appearance: Appearance
  onAppearanceChange: (appearance: Appearance) => Promise<boolean>
  onAddProfile: () => void
  /** `设置…` in the profile popover. */
  onOpenSettings: () => void
  /** Escape, backdrop, or the close button; App owns the dirty guard. */
  onCloseSettings: () => void
  onConnectionChanged: (connection: ConnectionView) => void
  /** A `检查连接` failure action; opens Settings › connection at its field. */
  onCheckConnection: (kind?: RunFailureKind) => void
  /** Settings' unsaved connection edits guard. */
  onConnectionDirtyChange: (dirty: boolean) => void
  onConnectionFocusConsumed: () => void
  /** The studio consumed the one-shot writing focus request. */
  onSurfaceFocusConsumed: () => void
  /** A fresh clean check for this profile; the studio shows it over the workspace. */
  cleanCheckNonce?: number | null
  onCleanCheckDone?: () => void
  /** One polite notice for a run that settled while another surface was shown. */
  runNotice?: RunNotice | null
  onViewRunNotice?: (notice: RunNotice) => void
}

/**
 * The post-onboarding chrome: rail + one scrolling surface, with the studio
 * keeping its own document bar. Onboarding and add-profile render outside it.
 */
export function AppShell({
  profile,
  profiles,
  connection,
  navigation,
  toast,
  journalCount = 0,
  pendingTopic,
  pendingDocumentId,
  pendingModel = null,
  onModelHandoffHandled,
  pendingOwnTopic = false,
  onOwnTopicHandled,
  onOpenModelText,
  onOwnTopic,
  onNavigate,
  onUseTopic,
  onTopicHandoffHandled,
  onOpenDocument,
  onDocumentHandoffHandled,
  onStartDrills,
  onProfileSwitched,
  onProfileUpdated,
  appearance,
  onAppearanceChange,
  onAddProfile,
  onOpenSettings,
  onCloseSettings,
  onConnectionChanged,
  onCheckConnection,
  onConnectionDirtyChange,
  onConnectionFocusConsumed,
  onSurfaceFocusConsumed,
  cleanCheckNonce = null,
  onCleanCheckDone,
  runNotice = null,
  onViewRunNotice
}: AppShellProps): JSX.Element {
  const { t } = useTranslation()
  const [showToast, setShowToast] = useState(toast)
  const [railCollapsed, setRailCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false
    let storage: Storage | null = null
    try {
      storage = window.localStorage
    } catch {
      // The responsive fallback still works without storage.
    }
    return readRailCollapsed(storage, window.matchMedia('(min-width: 900px)').matches)
  })
  const hasRailPreference = useRef(false)

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setShowToast(false), 4200)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const storage = (() => {
      try {
        return window.localStorage
      } catch {
        return null
      }
    })()
    hasRailPreference.current = hasRailCollapsePreference(storage)
    const media = window.matchMedia('(min-width: 900px)')
    const onWidthChanged = (): void => {
      if (!hasRailPreference.current) setRailCollapsed(!media.matches)
    }
    media.addEventListener('change', onWidthChanged)
    return () => media.removeEventListener('change', onWidthChanged)
  }, [])

  function toggleRail(): void {
    hasRailPreference.current = true
    setRailCollapsed((current) => {
      const next = !current
      let storage: Storage | null = null
      try {
        storage = window.localStorage
      } catch {
        // A non-persistent toggle still works for this session.
      }
      persistRailCollapsed(storage, next)
      return next
    })
  }

  return (
    <WindowFrame rail={{ collapsed: railCollapsed, onToggle: toggleRail }}>
      <div className="flex h-full min-h-0 flex-1 text-ink" inert={navigation.settingsOpen}>
        <a
          href="#main-surface"
          className="skip-link rounded-md bg-ink px-3 py-2 text-control text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
        >
          {t('shell.skipToContent')}
        </a>

        <Rail
          profile={profile}
          profiles={profiles}
          activeSurface={navigation.surface}
          journalCount={journalCount}
          collapsed={railCollapsed}
          onNavigate={onNavigate}
          onProfileSwitched={onProfileSwitched}
          onOpenSettings={onOpenSettings}
        />

        <main
          id="main-surface"
          tabIndex={-1}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-desk focus:outline-none"
        >
          <SurfaceView
            profile={profile}
            surface={navigation.surface}
            drillIntent={navigation.drillIntent}
            drillRequest={navigation.drillRequest}
            pendingTopic={pendingTopic}
            pendingDocumentId={pendingDocumentId}
            pendingModel={pendingModel}
            onModelHandoffHandled={onModelHandoffHandled}
            pendingOwnTopic={pendingOwnTopic}
            onOwnTopicHandled={onOwnTopicHandled}
            onOpenModelText={onOpenModelText}
            onOwnTopic={onOwnTopic}
            onNavigate={onNavigate}
            onUseTopic={onUseTopic}
            onTopicHandoffHandled={onTopicHandoffHandled}
            onOpenDocument={onOpenDocument}
            onDocumentHandoffHandled={onDocumentHandoffHandled}
            onStartDrills={onStartDrills}
            onCheckConnection={onCheckConnection}
            onProfileUpdated={onProfileUpdated}
            surfaceFocusRequest={navigation.surfaceFocusRequest}
            onSurfaceFocusConsumed={onSurfaceFocusConsumed}
            cleanCheckNonce={cleanCheckNonce}
            onCleanCheckDone={onCleanCheckDone}
          />
        </main>
      </div>

      {navigation.settingsOpen && (
        <SettingsWindow
          profile={profile}
          connection={connection}
          pendingSection={navigation.settingsSection}
          connectionFocus={navigation.connectionFocus}
          settingsRequest={navigation.settingsRequest}
          onProfileUpdated={onProfileUpdated}
          appearance={appearance}
          onAppearanceChange={onAppearanceChange}
          onAddProfile={onAddProfile}
          onConnectionChanged={onConnectionChanged}
          onConnectionDirtyChange={onConnectionDirtyChange}
          onConnectionFocusConsumed={onConnectionFocusConsumed}
          onClose={onCloseSettings}
        />
      )}

      {runNotice && (
        <div
          className="fixed inset-x-0 bottom-6 z-[60] flex justify-center px-6"
          role="status"
          aria-live="polite"
        >
          <div className="max-w-[520px] rounded-token border border-line-strong bg-card px-3.5 py-2.5 shadow-[var(--shadow-menu)]">
            <p className="text-control font-medium text-ink">
              {t(RUN_NOTICE_TITLE_KEYS[runNotice.kind])}
            </p>
            <p className="mt-0.5 text-label leading-[1.7] text-ink-2">
              {runNotice.sessionOnly && runNotice.kind === 'topics'
                ? t('runNotice.topicsSessionOnly')
                : t(RUN_NOTICE_BODY_KEYS[runNotice.kind][runNotice.outcome])}
            </p>
            <div className="mt-1.5 flex items-center gap-3">
              {onViewRunNotice && (
                <button
                  type="button"
                  className="rounded px-1 text-label text-ink underline underline-offset-2 transition-colors hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                  onClick={() => onViewRunNotice(runNotice)}
                >
                  {t(RUN_NOTICE_ACTION_KEYS[runNotice.kind])}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showToast && !runNotice && (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-6"
          role="status"
          aria-live="polite"
        >
          <p className="rounded-token border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-ink shadow-[var(--shadow-menu)]">
            {t('shell.toastSaved')}
          </p>
        </div>
      )}
    </WindowFrame>
  )
}
