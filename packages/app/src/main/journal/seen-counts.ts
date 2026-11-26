import { currentJournalIssueEvents, seenIssueCount, type JournalEvent } from '@sema/shared'
import type { DocumentStore } from '../documents/document-store'
import type { JournalStore } from './journal-store'

/**
 * The `见过 N 次` read path (docs/design/feedback-studio.md:95-101).
 *
 * Main reads the immutable version the report is showing, then counts matching
 * issue events across the profile's whole journal — same category AND same
 * normalized quote. The current issue's own event is already filed at settle,
 * so N includes it. The renderer receives only the numbers.
 */
export interface SeenCountsInput {
  documents: Pick<DocumentStore, 'get'>
  journal: Pick<JournalStore, 'read'>
  /** Main's upgrade reconciliation, so the count uses the current projection. */
  reconcile?: (profileId: string) => Promise<{ events: JournalEvent[] }>
  profileId: string
  documentId: string
  documentVersionId: string
}

export async function seenCountsForVersion(
  input: SeenCountsInput
): Promise<Record<string, number>> {
  const document = await input.documents.get(input.profileId, input.documentId)
  const version = document.versions.find((entry) => entry.id === input.documentVersionId)
  if (!version) return {}

  const events = input.reconcile
    ? (await input.reconcile(input.profileId)).events
    : (await input.journal.read(input.profileId)).events
  const filedForThisVersion = new Set<string>()
  for (const current of currentJournalIssueEvents(events)) {
    if (current.event.documentVersionId === version.id) {
      filedForThisVersion.add(current.issue.id)
    }
  }

  const counts: Record<string, number> = {}
  for (const issue of version.issues) {
    const stored = seenIssueCount(events, issue)
    // A replacement report can introduce a new id whose event is not yet in
    // the read, or keep an id whose original event was retracted. It still
    // counts as one current occurrence.
    counts[issue.id] = filedForThisVersion.has(issue.id) ? stored : stored + 1
  }
  return counts
}
