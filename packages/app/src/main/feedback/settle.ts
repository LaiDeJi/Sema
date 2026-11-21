import {
  buildIssueJournalEvent,
  buildLevelJournalEvent,
  type DocumentKind,
  type Feedback,
  type JournalEvent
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
  feedback: Feedback
  elapsedMs: number
}

export interface SettleDeps {
  documents: Pick<DocumentStore, 'applyReview'>
  journal: Pick<JournalStore, 'append'>
  newEventId: () => string
  now: () => string
}

export async function settleFeedbackRun(
  snapshot: SettleSnapshot,
  deps: SettleDeps
): Promise<RunSettleResult> {
  const review = await deps.documents.applyReview(snapshot.profileId, snapshot.documentId, {
    text: snapshot.text,
    issues: snapshot.feedback.issues,
    summaryL1: snapshot.feedback.summaryL1,
    estimatedLevel: snapshot.feedback.estimatedLevel,
    wordCount: snapshot.wordCount,
    model: snapshot.modelId,
    elapsedMs: snapshot.elapsedMs
  })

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
  return {
    documentVersionId: review.version.id,
    issueCount: snapshot.feedback.issues.length,
    replaced: review.replaced
  }
}
