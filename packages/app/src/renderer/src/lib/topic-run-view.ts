import type { TopicRefinement } from '@sema/shared'
import type { TopicRunMode } from './topics'

/**
 * Per-profile view state for a topic run that outlives the page component.
 * The run itself lives in main; only which reroll button and which refinement
 * the user had chosen needs to follow a remount or a profile switch. This is
 * session memory in the renderer module, never a persisted schema change.
 */
export interface TopicRunView {
  mode: TopicRunMode
  refinement: TopicRefinement | null
}

const views = new Map<string, TopicRunView>()

export function rememberTopicRunView(profileId: string, view: TopicRunView): void {
  views.set(profileId, view)
}

export function readTopicRunView(profileId: string): TopicRunView | null {
  return views.get(profileId) ?? null
}

export function clearTopicRunView(profileId: string): void {
  views.delete(profileId)
}
