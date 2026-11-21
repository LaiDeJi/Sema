import type { JSX } from 'react'
import { DrillsPage } from '../drills/drills-page'
import { JournalPage } from '../journal/journal-page'
import { SettingsPage } from '../settings/settings-page'
import { StudioSurface } from '../studio/studio-surface'
import { TopicsPage } from '../topics/topics-page'
import type { SettingsSection, SurfaceId } from '../../lib/shell'
import type { ConnectionView, ProfileSettings } from '@sema/shared'

export interface SurfaceViewProps {
  profile: ProfileSettings
  connection: ConnectionView | null
  surface: SurfaceId
  settingsSection: SettingsSection | null
  settingsRequest: number
  onNavigate: (surface: SurfaceId) => void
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
  onNavigate,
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
      return <JournalPage onStartDrills={() => onNavigate('drills')} />
    case 'drills':
      return <DrillsPage />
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
