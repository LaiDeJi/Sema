import {
  assessImprovement,
  buildLevelJournalEvent,
  invalidFeedbackFields,
  invalidImprovementFields,
  orderImprovementNotes,
  type DocumentKind,
  type Feedback,
  type Issue,
  type JournalEvent,
  type LevelRef,
  type ReasoningEffort,
  type ImprovementOutput,
  type ReviewKind,
  type TargetUnit
} from '@sema/shared'
import type { DocumentStore } from '../documents/document-store'
import type { JournalStore } from '../journal/journal-store'
import { planJournalReconciliation } from '../journal/reconcile'
import type { RunSettleResult } from './run-controller'

/**
 * One settled feedback run commits once, together
 * (docs/design/llm-call-states.md:71-95):
 *
 *   1. append a flat version, or replace the latest report for unchanged text;
 *   2. file the correction delta — issue events for new ids, append-only
 *      revisions for changed fixes/explanations, retractions for removed ids;
 *      an identical re-run files no issue events;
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
  /** `full` when this was the first review; `revision` against `revisionOf`. */
  reviewKind?: ReviewKind
  /** The prior correctness version a revision check was compared against. */
  revisionOf?: string
  /** Prior issues the revision check found resolved; not re-filed. */
  resolvedIssues?: Issue[]
  elapsedMs: number
}

export interface ImprovementSettleSnapshot {
  profileId: string
  documentId: string
  text: string
  wordCount: number
  /** The document's counting class; CJK uses character counting. */
  unit: TargetUnit
  modelId: string
  effort?: ReasoningEffort
  /** The learner's self-selected goal level at run time. */
  goalLevel: LevelRef
  improvement: ImprovementOutput
  /** The learner's guidance for this re-run; absent when there was none. */
  reason?: string
  /** Notes the run controller already dropped for invented quotes. */
  notesWithheld?: number
  elapsedMs: number
}

export interface SettleDeps {
  documents: Pick<DocumentStore, 'get' | 'applyReview' | 'restore'>
  /** Main's store always serializes; a pure test fake may omit the queue. */
  journal: Pick<JournalStore, 'append' | 'read'> & Partial<Pick<JournalStore, 'runExclusive'>>
  newEventId: () => string
  now: () => string
}

/** The pure reconciliation planner supplies the same delta for a new review. */

export async function settleFeedbackRun(
  snapshot: SettleSnapshot,
  deps: SettleDeps
): Promise<RunSettleResult> {
  // The document write and the journal delta are one unit against a concurrent
  // reconciliation: neither may observe the new version before its events.
  if (deps.journal.runExclusive) {
    return deps.journal.runExclusive(snapshot.profileId, () => settleUnlocked(snapshot, deps))
  }
  return settleUnlocked(snapshot, deps)
}

async function settleUnlocked(
  snapshot: SettleSnapshot,
  deps: SettleDeps
): Promise<RunSettleResult> {
  // Defense in depth: the run controller gates this before the settle too, but
  // no caller may write a placeholder report to a document version.
  const invalidFields = invalidFeedbackFields(snapshot.feedback)
  if (invalidFields.length > 0) {
    throw new Error(`invalid-feedback-content:${invalidFields.join(',')}`)
  }

  const previous = await deps.documents.get(snapshot.profileId, snapshot.documentId)
  const review = await deps.documents.applyReview(snapshot.profileId, snapshot.documentId, {
    text: snapshot.text,
    issues: snapshot.feedback.issues,
    summaryL1: snapshot.feedback.summaryL1,
    estimatedLevel: snapshot.feedback.estimatedLevel,
    wordCount: snapshot.wordCount,
    model: snapshot.modelId,
    ...(snapshot.effort !== undefined ? { effort: snapshot.effort } : {}),
    ...(snapshot.reviewKind !== undefined ? { reviewKind: snapshot.reviewKind } : {}),
    ...(snapshot.revisionOf !== undefined ? { revisionOf: snapshot.revisionOf } : {}),
    // Only a revision check resolves prior issues. A full review may carry an
    // empty list from its caller; the version contract must not receive it.
    ...(snapshot.reviewKind === 'revision' && snapshot.resolvedIssues !== undefined
      ? { resolvedIssues: snapshot.resolvedIssues }
      : {}),
    elapsedMs: snapshot.elapsedMs
  })

  let filedIssueCount: number
  try {
    const filedAt = deps.now()
    const { events: journalEvents } = await deps.journal.read(snapshot.profileId)
    // The same planner that repairs old ledgers builds this run's delta: an
    // identical report plans nothing, a changed correction plans a revision,
    // new ids plan issue events, and removed ids plan retractions.
    const delta = planJournalReconciliation({
      profileId: snapshot.profileId,
      documents: [review.document],
      events: journalEvents,
      newEventId: deps.newEventId
    })
    filedIssueCount = delta.filter((event) => event.kind === 'issue').length

    const events: JournalEvent[] = [
      ...delta,
      buildLevelJournalEvent({
        id: deps.newEventId(),
        profileId: snapshot.profileId,
        documentId: snapshot.documentId,
        documentVersionId: review.version.id,
        filedAt,
        framework: snapshot.feedback.estimatedLevel.framework,
        level: snapshot.feedback.estimatedLevel.level
      })
    ]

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
    issueCount: review.version.issues.length,
    filedIssueCount,
    replaced: review.replaced
  }
}

/**
 * Mode 2 commits one immutable improvement version and nothing else. There is
 * deliberately no journal append: an improvement is a model text, not a mistake,
 * so it must not create issue, stats, or drill records. The document write is
 * atomic; no later step can leave a half-committed improvement.
 */
export async function settleImprovementRun(
  snapshot: ImprovementSettleSnapshot,
  deps: { documents: Pick<DocumentStore, 'applyImprovement'> }
): Promise<RunSettleResult> {
  const invalid = invalidImprovementFields({
    text: snapshot.improvement.improvedText,
    notesL1: snapshot.improvement.notesL1
  })
  if (invalid.length > 0) {
    throw new Error(`invalid-improvement-content:${invalid.join(',')}`)
  }
  const completeness = assessImprovement({
    sourceText: snapshot.text,
    improvedText: snapshot.improvement.improvedText,
    notesL1: snapshot.improvement.notesL1,
    unit: snapshot.unit
  })
  if (!completeness.complete) {
    throw new Error(`invalid-improvement-content:${completeness.reasons.join(',')}`)
  }

  const droppedIndices = new Set(completeness.droppedNotes.map((note) => note.index))
  const keptNotes = snapshot.improvement.notesL1.filter((_, index) => !droppedIndices.has(index))
  const notesL1 = orderImprovementNotes({
    sourceText: snapshot.text,
    improvedText: snapshot.improvement.improvedText,
    notesL1: keptNotes
  })
  const notesWithheld = (snapshot.notesWithheld ?? 0) + completeness.droppedNotes.length

  const review = await deps.documents.applyImprovement(snapshot.profileId, snapshot.documentId, {
    text: snapshot.text,
    wordCount: snapshot.wordCount,
    model: snapshot.modelId,
    ...(snapshot.effort !== undefined ? { effort: snapshot.effort } : {}),
    elapsedMs: snapshot.elapsedMs,
    improvement: {
      text: snapshot.improvement.improvedText,
      notesL1,
      goalLevel: snapshot.goalLevel,
      ...(snapshot.reason !== undefined ? { reason: snapshot.reason } : {}),
      ...(notesWithheld > 0 ? { notesWithheld } : {})
    }
  })

  return {
    documentVersionId: review.version.id,
    issueCount: null,
    filedIssueCount: 0,
    replaced: false
  }
}
