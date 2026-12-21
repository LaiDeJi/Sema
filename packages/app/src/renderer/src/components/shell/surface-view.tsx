import type { JSX } from 'react'
import { DrillsPage } from '../drills/drills-page'
import { HistoryPage } from '../history/history-page'
import { JournalPage } from '../journal/journal-page'
import { StudioSurface } from '../studio/studio-surface'
import { TopicsPage } from '../topics/topics-page'
import type { DrillIntent, SurfaceId } from '../../lib/shell'
import type { ModelTextHandoff, TopicHandoff } from '../../lib/topics'
import type { ProfileSettings, RunFailureKind } from '@sema/shared'

export interface SurfaceViewProps {
  profile: ProfileSettings
  surface: SurfaceId
  /** Pending drill scope for #24; the journal's one handoff. */
  drillIntent: DrillIntent | null
  drillRequest: number
  /** `用这篇`: App-level pending handoff passed through to the studio (#26). */
  pendingTopic: TopicHandoff | null
  /** A history row's pick; the studio opens it once it mounts. */
  pendingDocumentId: string | null
  pendingModel?: ModelTextHandoff | null
  onModelHandoffHandled?: () => void
  pendingOwnTopic?: boolean
  onOwnTopicHandled?: () => void
  onOpenModelText?: (handoff: ModelTextHandoff) => void
  onOwnTopic?: () => void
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
  /** Explicit navigation to Writing asks the editor for focus once. */
  surfaceFocusRequest: number
  onSurfaceFocusConsumed: () => void
  /** A fresh clean check for this profile; only Writing renders it. */
  cleanCheckNonce?: number | null
  onCleanCheckDone?: () => void
}

/**
 * The one route switch: writing, history, journal, drills, topics, and settings
 * each own their page; the shell passes ids, intents, and the active profile.
 */
export function SurfaceView({
  profile,
  surface,
  drillIntent,
  drillRequest,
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
  onCheckConnection,
  onProfileUpdated,
  surfaceFocusRequest,
  onSurfaceFocusConsumed,
  cleanCheckNonce = null,
  onCleanCheckDone
}: SurfaceViewProps): JSX.Element {
  switch (surface) {
    case 'writing':
      return (
        <StudioSurface
          profile={profile}
          pendingTopic={pendingTopic}
          pendingDocumentId={pendingDocumentId}
          pendingModel={pendingModel}
          onModelHandoffHandled={onModelHandoffHandled}
          pendingOwnTopic={pendingOwnTopic}
          onOwnTopicHandled={onOwnTopicHandled}
          onTopicHandoffHandled={onTopicHandoffHandled}
          onDocumentHandoffHandled={onDocumentHandoffHandled}
          onNavigate={onNavigate}
          onCheckConnection={onCheckConnection}
          focusRequest={surfaceFocusRequest}
          onFocusConsumed={onSurfaceFocusConsumed}
          cleanCheckNonce={cleanCheckNonce}
          onCleanCheckDone={onCleanCheckDone}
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
          onOpenModelText={onOpenModelText}
          onOwnTopic={onOwnTopic}
          onCheckConnection={onCheckConnection}
        />
      )
  }
}
