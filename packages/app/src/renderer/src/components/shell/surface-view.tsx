import type { JSX } from 'react'
import { DrillsPage } from '../drills/drills-page'
import { JournalPage } from '../journal/journal-page'
import { SettingsPage } from '../settings/settings-page'
import { StudioSurface } from '../studio/studio-surface'
import { TopicsPage } from '../topics/topics-page'
import type { DrillIntent, SettingsSection, SurfaceId } from '../../lib/shell'
import type { ConnectionView, ProfileSettings } from '@sema/shared'

export interface SurfaceViewProps {
  profile: ProfileSettings
  connection: ConnectionView | null
  surface: SurfaceId
  settingsSection: SettingsSection | null
  settingsRequest: number
  /** Pending drill scope for #24; the journal's one handoff. */
  drillIntent: DrillIntent | null
  drillRequest: number
  onNavigate: (surface: SurfaceId) => void
  onStartDrills: (intent: DrillIntent) => void
  onCheckConnection: () => void
  onProfileUpdated: (profile: ProfileSettings) => void
  onAddProfile: () => void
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
  settingsRequest,
  drillIntent,
  drillRequest,
  onNavigate,
  onStartDrills,
  onCheckConnection,
  onProfileUpdated,
  onAddProfile
}: SurfaceViewProps): JSX.Element {
  switch (surface) {
    case 'writing':
      return (
        <StudioSurface
          profile={profile}
          onNavigate={onNavigate}
          onCheckConnection={onCheckConnection}
        />
      )
    case 'journal':
      return <JournalPage key={profile.id} profile={profile} onStartDrills={onStartDrills} />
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
      return <TopicsPage />
    case 'settings':
      return (
        <SettingsPage
          profile={profile}
          connection={connection}
          pendingSection={settingsSection}
          settingsRequest={settingsRequest}
          onProfileUpdated={onProfileUpdated}
          onAddProfile={onAddProfile}
        />
      )
  }
}
