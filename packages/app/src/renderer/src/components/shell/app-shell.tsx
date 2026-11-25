import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionView, ProfileSettings, RunFailureKind } from '@sema/shared'
import type { DrillIntent, ShellNavigation, SurfaceId } from '../../lib/shell'
import type { TopicHandoff } from '../../lib/topics'
import { Rail } from './rail'
import { SurfaceView } from './surface-view'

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
  onAddProfile: () => void
  onOpenConnectionSettings: () => void
  onConnectionChanged: (connection: ConnectionView) => void
  /** A `检查连接` failure action; opens Settings › connection at its field. */
  onCheckConnection: (kind?: RunFailureKind) => void
  /** Settings' unsaved connection edits guard. */
  onConnectionDirtyChange: (dirty: boolean) => void
  onConnectionFocusConsumed: () => void
  /** The studio consumed the one-shot writing focus request. */
  onSurfaceFocusConsumed: () => void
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
  onNavigate,
  onUseTopic,
  onTopicHandoffHandled,
  onOpenDocument,
  onDocumentHandoffHandled,
  onStartDrills,
  onProfileSwitched,
  onProfileUpdated,
  onAddProfile,
  onOpenConnectionSettings,
  onConnectionChanged,
  onCheckConnection,
  onConnectionDirtyChange,
  onConnectionFocusConsumed,
  onSurfaceFocusConsumed
}: AppShellProps): JSX.Element {
  const { t } = useTranslation()
  const [showToast, setShowToast] = useState(toast)

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setShowToast(false), 4200)
    return () => window.clearTimeout(timer)
  }, [toast])

  return (
    <div className="flex h-full min-h-0 bg-desk text-ink">
      <a
        href="#main-surface"
        className="fixed start-4 top-3 z-[200] -translate-y-[160%] rounded-md bg-ink px-3 py-2 text-[13px] text-accent-ink transition-transform focus:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
      >
        {t('shell.skipToContent')}
      </a>

      <Rail
        profile={profile}
        profiles={profiles}
        connection={connection}
        activeSurface={navigation.surface}
        journalCount={journalCount}
        onNavigate={onNavigate}
        onProfileSwitched={onProfileSwitched}
        onAddProfile={onAddProfile}
        onOpenConnectionSettings={onOpenConnectionSettings}
        onConnectionChanged={onConnectionChanged}
      />

      <main
        id="main-surface"
        tabIndex={-1}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-desk focus:outline-none"
      >
        <SurfaceView
          profile={profile}
          connection={connection}
          surface={navigation.surface}
          settingsSection={navigation.settingsSection}
          connectionFocus={navigation.connectionFocus}
          settingsRequest={navigation.settingsRequest}
          drillIntent={navigation.drillIntent}
          drillRequest={navigation.drillRequest}
          pendingTopic={pendingTopic}
          pendingDocumentId={pendingDocumentId}
          onNavigate={onNavigate}
          onUseTopic={onUseTopic}
          onTopicHandoffHandled={onTopicHandoffHandled}
          onOpenDocument={onOpenDocument}
          onDocumentHandoffHandled={onDocumentHandoffHandled}
          onStartDrills={onStartDrills}
          onCheckConnection={onCheckConnection}
          onProfileUpdated={onProfileUpdated}
          onAddProfile={onAddProfile}
          onConnectionChanged={onConnectionChanged}
          onConnectionDirtyChange={onConnectionDirtyChange}
          onConnectionFocusConsumed={onConnectionFocusConsumed}
          surfaceFocusRequest={navigation.surfaceFocusRequest}
          onSurfaceFocusConsumed={onSurfaceFocusConsumed}
        />
      </main>

      {showToast && (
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
    </div>
  )
}
