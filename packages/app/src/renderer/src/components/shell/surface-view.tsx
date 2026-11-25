import type { JSX } from 'react'
import { DrillsPage } from '../drills/drills-page'
import { HistoryPage } from '../history/history-page'
import { JournalPage } from '../journal/journal-page'
import { SettingsPage } from '../settings/settings-page'
import { StudioSurface } from '../studio/studio-surface'
import { TopicsPage } from '../topics/topics-page'
import type { ConnectionFocus, DrillIntent, SettingsSection, SurfaceId } from '../../lib/shell'
import type { TopicHandoff } from '../../lib/topics'
import type { ConnectionView, ProfileSettings, RunFailureKind } from '@sema/shared'

export interface SurfaceViewProps {
  profile: ProfileSettings
  connection: ConnectionView | null
  surface: SurfaceId
  settingsSection: SettingsSection | null
  connectionFocus: ConnectionFocus | null
  settingsRequest: number
  /** Pending drill scope for #24; the journal's one handoff. */
  drillIntent: DrillIntent | null
  drillRequest: number
  /** `用这篇`: App-level pending handoff passed through to the studio (#26). */
  pendingTopic: TopicHandoff | null
  /** A history row's pick; the studio opens it once it mounts. */
  pendingDocumentId: string | null
  onNavigate: (surface: SurfaceId) => void
  onUseTopic: (handoff: TopicHandoff) => void
  /** #26 clears the pending handoff after opening the prefilled panel. */
  onTopicHandoffHandled: () => void
  /** A history row's pick, cleared once the studio has opened it. */
  onOpenDocument: (documentId: string) => void
  onDocumentHandoffHandled: () => void
  onStartDrills: (intent: DrillIntent) => void
  onCheckConnection: (kind?: RunFailureKind) => void
  onProfileUpdated: (profile: ProfileSettings) => void
  onAddProfile: () => void
  onConnectionChanged: (connection: ConnectionView) => void
  onConnectionDirtyChange: (dirty: boolean) => void
  onConnectionFocusConsumed: () => void
  /** Explicit navigation to Writing asks the editor for focus once. */
  surfaceFocusRequest: number
  onSurfaceFocusConsumed: () => void
}

/**
 * The one route switch: writing, history, journal, drills, topics, and settings
 * each own their page; the shell passes ids, intents, and the active profile.
 */
export function SurfaceView({
  profile,
  connection,
  surface,
  settingsSection,
  connectionFocus,
  settingsRequest,
  drillIntent,
  drillRequest,
  pendingTopic,
  pendingDocumentId,
  onNavigate,
  onUseTopic,
  onTopicHandoffHandled,
  onOpenDocument,
  onDocumentHandoffHandled,
  onStartDrills,
  onCheckConnection,
  onProfileUpdated,
  onAddProfile,
  onConnectionChanged,
  onConnectionDirtyChange,
  onConnectionFocusConsumed,
  surfaceFocusRequest,
  onSurfaceFocusConsumed
}: SurfaceViewProps): JSX.Element {
  switch (surface) {
    case 'writing':
      return (
        <StudioSurface
          profile={profile}
          pendingTopic={pendingTopic}
          pendingDocumentId={pendingDocumentId}
          onTopicHandoffHandled={onTopicHandoffHandled}
          onDocumentHandoffHandled={onDocumentHandoffHandled}
          onNavigate={onNavigate}
          onCheckConnection={onCheckConnection}
          focusRequest={surfaceFocusRequest}
          onFocusConsumed={onSurfaceFocusConsumed}
        />
      )
    case 'history':
      return (
        <HistoryPage
          key={profile.id}
          profile={profile}
          onOpenDocument={onOpenDocument}
          onStartWriting={() => onNavigate('writing')}
        />
      )
    case 'journal':
      return (
        <JournalPage
          key={profile.id}
          profile={profile}
          onStartDrills={onStartDrills}
          onCheckConnection={onCheckConnection}
          onProfileUpdated={onProfileUpdated}
        />
      )
    case 'drills':
      return (
        <DrillsPage
          key={profile.id}
          profile={profile}
          intent={drillIntent}
          request={drillRequest}
          onNavigate={onNavigate}
          onCheckConnection={onCheckConnection}
        />
      )
    case 'topics':
      return (
        <TopicsPage
          key={profile.id}
          profile={profile}
          onUseTopic={onUseTopic}
          onCheckConnection={onCheckConnection}
        />
      )
    case 'settings':
      return (
        <SettingsPage
          profile={profile}
          connection={connection}
          pendingSection={settingsSection}
          connectionFocus={connectionFocus}
          onConnectionFocusConsumed={onConnectionFocusConsumed}
          settingsRequest={settingsRequest}
          onProfileUpdated={onProfileUpdated}
          onAddProfile={onAddProfile}
          onConnectionChanged={onConnectionChanged}
          onConnectionDirtyChange={onConnectionDirtyChange}
        />
      )
  }
}
