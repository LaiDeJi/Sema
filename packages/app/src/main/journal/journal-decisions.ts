import { randomUUID } from 'node:crypto'
import {
  buildExclusionJournalEvent,
  journalCount,
  type JournalEvent,
  type JournalExcludeRequest,
  type JournalDecisionResult,
  type JournalUnexcludeRequest
} from '@sema/shared'
import type { JournalStore } from './journal-store'

/**
 * The journal's only writes: append-only exclusions and undos (#9, #25).
 *
 * The ledger is the source of truth, so each decision is one new event and the
 * target snapshot is never touched. The last decision per target wins on read
 * (`journalExclusions`), which is what makes an index rebuild replay the same
 * visible state. Ownership is checked against the event's own `profileId`: a
 * profile can only decide on its own issues.
 */
export interface JournalDecisionsDeps {
  journal: Pick<JournalStore, 'read' | 'append'>
  now?: () => string
  newEventId?: () => string
}

export interface JournalDecisions {
  exclude(request: JournalExcludeRequest): Promise<JournalDecisionResult>
  unexclude(request: JournalUnexcludeRequest): Promise<JournalDecisionResult>
}

export function createJournalDecisions(deps: JournalDecisionsDeps): JournalDecisions {
  const now = deps.now ?? (() => new Date().toISOString())
  const newEventId = deps.newEventId ?? (() => randomUUID())

  async function decide(
    request: { profileId: string; eventId: string },
    action: 'exclude' | 'undo',
    build: (target: { documentId: string }, at: string) => JournalEvent[]
  ): Promise<JournalDecisionResult> {
    const { events } = await deps.journal.read(request.profileId)
    const target = events.find(
      (event) =>
        event.kind === 'issue' &&
        event.id === request.eventId &&
        event.profileId === request.profileId
    )
    if (!target) throw new Error('journal-event-not-found')

    const at = now()
    const appended = build({ documentId: target.documentId }, at)
    await deps.journal.append(request.profileId, appended)
    const next = [...events, ...appended]
    return {
      eventId: request.eventId,
      excluded: action === 'exclude',
      totals: journalCount(next)
    }
  }

  return {
    exclude(request) {
      return decide(request, 'exclude', (target, at) => [
        buildExclusionJournalEvent({
          id: newEventId(),
          profileId: request.profileId,
          documentId: target.documentId,
          targetEventId: request.eventId,
          action: 'exclude',
          outcome: request.outcome,
          ...(request.reasonL1 !== undefined ? { reasonL1: request.reasonL1 } : {}),
          filedAt: at,
          at
        })
      ])
    },

    unexclude(request) {
      return decide(request, 'undo', (target, at) => [
        buildExclusionJournalEvent({
          id: newEventId(),
          profileId: request.profileId,
          documentId: target.documentId,
          targetEventId: request.eventId,
          action: 'undo',
          filedAt: at,
          at
        })
      ])
    }
  }
}
