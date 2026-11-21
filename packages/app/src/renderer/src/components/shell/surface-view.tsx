import type { JSX } from 'react'
import { DrillsPage } from '../drills/drills-page'
import { JournalPage } from '../journal/journal-page'
import { SettingsPage } from '../settings/settings-page'
import { StudioSurface } from '../studio/studio-surface'
import { TopicsPage } from '../topics/topics-page'
import type { SettingsSection, SurfaceId } from '../../lib/shell'
import type { ProfileSettings } from '@sema/shared'

export interface SurfaceViewProps {
  profile: ProfileSettings
  surface: SurfaceId
  settingsSection: SettingsSection | null
  settingsRequest: number
  onNavigate: (surface: SurfaceId) => void
  onCheckConnection: () => void
}

/**
 * The one route switch. #19 wires document creation inside the studio, #22/#23/
 * #24 replace their placeholder page, and #27 replaces SettingsPage's sections.
 */
export function SurfaceView({
  profile,
  surface,
  settingsSection,
  settingsRequest,
  onNavigate,
  onCheckConnection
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
      return <SettingsPage pendingSection={settingsSection} settingsRequest={settingsRequest} />
  }
}
