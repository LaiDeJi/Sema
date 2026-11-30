import {
  buildIssueJournalEvent,
  buildIssueRetractionJournalEvent,
  buildIssueRevisionJournalEvent,
  buildReviewRetractionJournalEvent,
  currentJournalIssueEvents,
  invalidFeedbackFields,
  normalizeQuote,
  retractedJournalEventIds,
  reviewModeOf,
  type Document,
  type DocumentVersion,
  type Issue,
  type JournalEvent,
  type JournalIssueEvent
} from '@sema/shared'
import type { DocumentStore } from '../documents/document-store'
import type { JournalStore } from './journal-store'

/**
 * Upgrade reconciliation for journals written before replacement reports kept
 * their issue addresses (docs/design/journal-stats.md).
 *
 * Every stored version is the canonical report. For each version the planner
 * matches current issues to the original `issue` events by id first, then by
 * normalized quote + exact span + category for a legacy report whose ids
 * changed. A changed correction appends an `issue_revision`, a missing issue
 * appends a normal `issue` event, and an old filing no longer in the report
 * appends an `issue_retraction`. Nothing is mutated or deleted, so a second run
 * plans nothing.
 */

export interface JournalReconciliationInput {
  profileId: string
  documents: readonly Document[]
  events: readonly JournalEvent[]
  newEventId: () => string
}

function versionKey(documentId: string, versionId: string): string {
  return `${documentId}\u0000${versionId}`
}

function eventVersionKey(event: JournalIssueEvent): string {
  return versionKey(event.documentId, event.documentVersionId)
}

function absoluteTarget(event: JournalIssueEvent): { start: number; end: number } {
  return {
    start: event.sentenceStart + event.targetStart,
    end: event.sentenceStart + event.targetEnd
  }
}

function legacyIdentityMatches(event: JournalIssueEvent, issue: Issue): boolean {
  const target = absoluteTarget(event)
  return (
    normalizeQuote(event.issue.quote) === normalizeQuote(issue.quote) &&
    target.start === issue.start &&
    target.end === issue.end &&
    event.issue.category.trim() === issue.category.trim()
  )
}

/** The whole projected issue must match before a repeat run stays silent. */
function issueEquals(left: Issue, right: Issue): boolean {
  return (
    left.id === right.id &&
    left.quote === right.quote &&
    left.category.trim() === right.category.trim() &&
    left.suggestedFix === right.suggestedFix &&
    left.explanationL1 === right.explanationL1
  )
}

function replannedEvents(
  input: JournalReconciliationInput,
  version: DocumentVersion,
  document: Document,
  versionEvents: readonly JournalIssueEvent[],
  liveIssueByEventId: ReadonlyMap<string, Issue>
): JournalEvent[] {
  const currentIds = new Set(version.issues.map((issue) => issue.id))
  const matched = new Set<string>()
  const matchByIssueId = new Map<string, JournalIssueEvent>()
  const liveEvents = versionEvents.filter((event) => liveIssueByEventId.has(event.id))

  // 1. The normal path: the report kept the issue id, so its original filing
  // (or the latest revision of it) is the one address to preserve.
  for (const issue of version.issues) {
    const event = liveEvents.find(
      (candidate) =>
        !matched.has(candidate.id) &&
        (candidate.issue.id === issue.id || liveIssueByEventId.get(candidate.id)?.id === issue.id)
    )
    if (event === undefined) continue
    matched.add(event.id)
    matchByIssueId.set(issue.id, event)
  }

  // 2. Legacy replacement reports changed ids without changing the mistake.
  // Only an unclaimed old filing whose id is absent from the whole current
  // report may be adopted; one-to-one matching keeps aliases from stealing it.
  for (const issue of version.issues) {
    if (matchByIssueId.has(issue.id)) continue
    const event = liveEvents.find((candidate) => {
      if (matched.has(candidate.id)) return false
      const latest = liveIssueByEventId.get(candidate.id)
      if (currentIds.has(candidate.issue.id) || (latest && currentIds.has(latest.id))) {
        return false
      }
      return legacyIdentityMatches(candidate, issue)
    })
    if (event === undefined) continue
    matched.add(event.id)
    matchByIssueId.set(issue.id, event)
  }

  const events: JournalEvent[] = []
  for (const issue of version.issues) {
    const event = matchByIssueId.get(issue.id)
    if (event === undefined) {
      events.push(
        buildIssueJournalEvent({
          id: input.newEventId(),
          profileId: input.profileId,
          documentId: document.id,
          documentVersionId: version.id,
          documentTitle: document.meta.title,
          documentKind: document.meta.kind,
          filedAt: version.reviewedAt,
          text: version.text,
          issue
        })
      )
      continue
    }

    const projected = liveIssueByEventId.get(event.id) ?? event.issue
    if (issueEquals(issue, projected)) continue
    events.push(
      buildIssueRevisionJournalEvent({
        id: input.newEventId(),
        profileId: input.profileId,
        documentId: document.id,
        documentVersionId: version.id,
        targetEventId: event.id,
        filedAt: version.reviewedAt,
        issue
      })
    )
  }

  for (const event of versionEvents) {
    if (matched.has(event.id)) continue
    // Already retracted: the live projection no longer has it, so a repeat run
    // must not append another retraction.
    if (!liveIssueByEventId.has(event.id)) continue
    events.push(
      buildIssueRetractionJournalEvent({
        id: input.newEventId(),
        profileId: input.profileId,
        documentId: document.id,
        documentVersionId: version.id,
        targetEventId: event.id,
        filedAt: version.reviewedAt
      })
    )
  }

  return events
}

/** The pure plan: the exact append-only events one reconciliation needs. */
export function planJournalReconciliation(input: JournalReconciliationInput): JournalEvent[] {
  const issueEventsByVersion = new Map<string, JournalIssueEvent[]>()
  const levelEventsByVersion = new Map<string, JournalEvent[]>()
  const retractedVersions = new Set<string>()
  for (const event of input.events) {
    if (event.kind === 'issue') {
      const key = eventVersionKey(event)
      const list = issueEventsByVersion.get(key)
      if (list) list.push(event)
      else issueEventsByVersion.set(key, [event])
      continue
    }
    if (event.kind === 'level') {
      const key = versionKey(event.documentId, event.documentVersionId)
      const list = levelEventsByVersion.get(key)
      if (list) list.push(event)
      else levelEventsByVersion.set(key, [event])
      continue
    }
    if (event.kind === 'review_retraction') {
      retractedVersions.add(versionKey(event.documentId, event.documentVersionId))
    }
  }

  const retractedEventIds = retractedJournalEventIds(input.events)
  const liveIssueByEventId = new Map(
    currentJournalIssueEvents(input.events).map(({ event, issue }) => [event.id, issue] as const)
  )

  const events: JournalEvent[] = []
  const documents = [...input.documents].sort((left, right) => left.id.localeCompare(right.id))
  for (const document of documents) {
    for (const version of document.versions) {
      const key = versionKey(document.id, version.id)
      const versionEvents = issueEventsByVersion.get(key) ?? []
      // Improvement versions carry no issues and never filed a journal event.
      const invalidFields =
        reviewModeOf(version) === 'improvement' || version.summaryL1 === undefined
          ? []
          : invalidFeedbackFields({
              summaryL1: version.summaryL1,
              issues: version.issues
            })

      // An invalid stored report is never replanned into new issue events. Its
      // still-live issue and level events get exactly one retraction; the raw
      // version and every original event stay in place.
      if (invalidFields.length > 0) {
        if (retractedVersions.has(key)) continue
        const targetEventIds = [
          ...versionEvents
            .filter((event) => liveIssueByEventId.has(event.id))
            .map((event) => event.id),
          ...(levelEventsByVersion.get(key) ?? [])
            .filter((event) => !retractedEventIds.has(event.id))
            .map((event) => event.id)
        ]
        if (targetEventIds.length === 0) continue
        events.push(
          buildReviewRetractionJournalEvent({
            id: input.newEventId(),
            profileId: input.profileId,
            documentId: document.id,
            documentVersionId: version.id,
            filedAt: version.reviewedAt,
            targetEventIds,
            invalidFields
          })
        )
        continue
      }

      if (versionEvents.length === 0 && version.issues.length === 0) continue
      events.push(...replannedEvents(input, version, document, versionEvents, liveIssueByEventId))
    }
  }
  return events
}

export interface JournalReconcilerDeps {
  journal: Pick<JournalStore, 'read' | 'append' | 'runExclusive'>
  documents: Pick<DocumentStore, 'all'>
  newEventId: () => string
}

export interface JournalReconcileResult {
  /** The ledger after this run's append, ready for the read that follows. */
  events: JournalEvent[]
  warnings: string[]
  appended: number
}

export interface JournalReconciler {
  reconcile(profileId: string): Promise<JournalReconcileResult>
}

export function createJournalReconciler(deps: JournalReconcilerDeps): JournalReconciler {
  return {
    reconcile(profileId) {
      return deps.journal.runExclusive(profileId, async () => {
        const [{ events, warnings }, documents] = await Promise.all([
          deps.journal.read(profileId),
          deps.documents.all(profileId)
        ])
        const appended = planJournalReconciliation({
          profileId,
          documents,
          events,
          newEventId: deps.newEventId
        })
        if (appended.length === 0) return { events, warnings, appended: 0 }
        await deps.journal.append(profileId, appended)
        return { events: [...events, ...appended], warnings, appended: appended.length }
      })
    }
  }
}
