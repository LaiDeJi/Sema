import type { JSX } from 'react'
import { DrillsPage } from '../drills/drills-page'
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
  onNavigate: (surface: SurfaceId) => void
  onUseTopic: (handoff: TopicHandoff) => void
  /** #26 clears the pending handoff after opening the prefilled panel. */
  onTopicHandoffHandled: () => void
  onStartDrills: (intent: DrillIntent) => void
  onCheckConnection: (kind?: RunFailureKind) => void
  onProfileUpdated: (profile: ProfileSettings) => void
  onAddProfile: () => void
  onConnectionChanged: (connection: ConnectionView) => void
  onConnectionDirtyChange: (dirty: boolean) => void
  onConnectionFocusConsumed: () => void
}

/**
 * The one route switch. #19 wires document creation inside the studio, #22/#23/
 * #24 replace their placeholder page, and #27 replaces SettingsPage's sections.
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
  onNavigate,
  onUseTopic,
  onTopicHandoffHandled,
  onStartDrills,
  onCheckConnection,
  onProfileUpdated,
  onAddProfile,
  onConnectionChanged,
  onConnectionDirtyChange,
  onConnectionFocusConsumed
}: SurfaceViewProps): JSX.Element {
  switch (surface) {
    case 'writing':
      return (
        <StudioSurface
          profile={profile}
          pendingTopic={pendingTopic}
          onTopicHandoffHandled={onTopicHandoffHandled}
          onNavigate={onNavigate}
          onCheckConnection={onCheckConnection}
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
