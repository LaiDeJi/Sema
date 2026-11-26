import {
  buildIssueJournalEvent,
  buildLevelJournalEvent,
  type DocumentKind,
  type Feedback,
  type JournalEvent,
  type ReasoningEffort
} from '@sema/shared'
import type { DocumentStore } from '../documents/document-store'
import type { JournalStore } from '../journal/journal-store'
import type { RunSettleResult } from './run-controller'

/**
 * One settled feedback run commits once, together
 * (docs/design/llm-call-states.md:71-95):
 *
 *   1. append a flat version, or replace the latest report for unchanged text;
 *   2. file one `issue` event per issue — none for zero-issue or unchanged;
 *   3. file exactly one `level` event;
 *   4. only then may the renderer show the report.
 *
 * The document write is atomic; the journal append is a single O_APPEND write
 * after it. A throw before step 4 fails the run, so the engine never shows a
 * report that was not committed.
 */
export interface SettleSnapshot {
  profileId: string
  documentId: string
  documentTitle: string
  documentKind: DocumentKind
  text: string
  wordCount: number
  framework: Feedback['estimatedLevel']['framework']
  modelId: string
  effort?: ReasoningEffort
  feedback: Feedback
  elapsedMs: number
}

export interface SettleDeps {
  documents: Pick<DocumentStore, 'get' | 'applyReview' | 'restore'>
  journal: Pick<JournalStore, 'append'>
  newEventId: () => string
  now: () => string
}

export async function settleFeedbackRun(
  snapshot: SettleSnapshot,
  deps: SettleDeps
): Promise<RunSettleResult> {
  const previous = await deps.documents.get(snapshot.profileId, snapshot.documentId)
  const review = await deps.documents.applyReview(snapshot.profileId, snapshot.documentId, {
    text: snapshot.text,
    issues: snapshot.feedback.issues,
    summaryL1: snapshot.feedback.summaryL1,
    estimatedLevel: snapshot.feedback.estimatedLevel,
    wordCount: snapshot.wordCount,
    model: snapshot.modelId,
    ...(snapshot.effort !== undefined ? { effort: snapshot.effort } : {}),
    elapsedMs: snapshot.elapsedMs
  })

  try {
    const filedAt = deps.now()
    const events: JournalEvent[] = review.replaced
      ? []
      : snapshot.feedback.issues.map((issue) =>
          buildIssueJournalEvent({
            id: deps.newEventId(),
            profileId: snapshot.profileId,
            documentId: snapshot.documentId,
            documentVersionId: review.version.id,
            documentTitle: snapshot.documentTitle,
            documentKind: snapshot.documentKind,
            filedAt,
            text: snapshot.text,
            issue
          })
        )

    events.push(
      buildLevelJournalEvent({
        id: deps.newEventId(),
        profileId: snapshot.profileId,
        documentId: snapshot.documentId,
        documentVersionId: review.version.id,
        filedAt,
        framework: snapshot.feedback.estimatedLevel.framework,
        level: snapshot.feedback.estimatedLevel.level
      })
    )

    await deps.journal.append(snapshot.profileId, events)
  } catch (error) {
    // The document write succeeded but the ledger did not: put the document
    // back so a failed settle leaves no half-committed version behind. A crash
    // between the two writes is the remaining (accepted) window.
    try {
      await deps.documents.restore(snapshot.profileId, previous)
    } catch {
      // Keep the journal error; the report is failed either way.
    }
    throw error
  }

  return {
    documentVersionId: review.version.id,
    issueCount: snapshot.feedback.issues.length,
    filedIssueCount: review.replaced ? 0 : snapshot.feedback.issues.length,
    replaced: review.replaced
  }
}
