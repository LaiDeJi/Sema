import { seenIssueCount } from '@sema/shared'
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

  const { events } = await input.journal.read(input.profileId)
  const filedForThisVersion = new Set<string>()
  for (const event of events) {
    if (event.kind === 'issue' && event.documentVersionId === version.id) {
      filedForThisVersion.add(event.issue.id)
    }
  }

  const counts: Record<string, number> = {}
  for (const issue of version.issues) {
    const stored = seenIssueCount(events, issue)
    // An unchanged re-run files no new issue events but replaces the report, so
    // the current issue may have no event of its own. It still counts as one.
    counts[issue.id] = filedForThisVersion.has(issue.id) ? stored : stored + 1
  }
  return counts
}
