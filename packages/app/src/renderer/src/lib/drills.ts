import type { DrillAttempt, DrillCounts, DrillScope, DrillVerdict } from '@sema/shared'

/**
 * Renderer-only derivations for 专项练习. The summary takeaway is computed here
 * from the stored counts — never a second model call — and progress pips are a
 * pure projection of the recorded results.
 */

export type DrillPipStatus = 'solved' | 'partial' | 'offTarget' | 'skipped' | 'current' | 'future'

export interface DrillResultLike {
  status: 'judged' | 'skipped'
  verdict: DrillVerdict | null
}

/** What one exercise leaves in the round once it is judged or skipped. */
export interface DrillResultEntry extends DrillResultLike {
  /** The judge's L1 note; null for a skip. */
  noteL1: string | null
  /** The final answer, kept exactly as submitted. */
  answer: string
  /** True once `当时的解释` was opened for this exercise. */
  hintUsed: boolean
}

/**
 * Restores one recorded attempt to the round's live result shape. Main keeps
 * attempts in memory until `结束本轮`, so returning to a round after navigation
 * shows exactly the verdict that was already recorded.
 */
export function drillResultFromAttempt(attempt: DrillAttempt): DrillResultEntry {
  return {
    status: attempt.status,
    verdict: attempt.verdict,
    noteL1: attempt.noteL1,
    answer: attempt.answer,
    hintUsed: attempt.hintUsed
  }
}

/**
 * One pip per exercise. A recorded exercise keeps its verdict colour; the
 * current one is grey, and anything after it stays a hairline.
 */
export function drillPipStatuses(
  sourceEventIds: readonly string[],
  results: ReadonlyMap<string, DrillResultLike>,
  currentIndex: number
): DrillPipStatus[] {
  return sourceEventIds.map((sourceEventId, index) => {
    const result = results.get(sourceEventId)
    if (result) {
      if (result.status === 'skipped' || result.verdict === null) return 'skipped'
      return result.verdict
    }
    return index === currentIndex ? 'current' : 'future'
  })
}

export type DrillTakeawayKey =
  'allSolved' | 'meaningDrift' | 'mostlySolved' | 'mostlyUnfinished' | 'allSkipped' | 'none'

export interface DrillTakeaway {
  key: DrillTakeawayKey
  values: Record<string, number>
}

/**
 * The local takeaway: one sentence chosen from the verdict mix. It never calls
 * the model, never scores, and never claims more than the counts support.
 */
export function drillTakeaway(counts: DrillCounts): DrillTakeaway {
  if (counts.recorded === 0) return { key: 'none', values: {} }
  if (counts.skipped === counts.recorded) {
    return { key: 'allSkipped', values: { count: counts.skipped } }
  }
  if (counts.solved === counts.recorded) {
    return { key: 'allSolved', values: { count: counts.solved } }
  }
  if (counts.offTarget > 0 && counts.offTarget >= counts.solved + counts.partial) {
    return { key: 'meaningDrift', values: { count: counts.offTarget } }
  }
  const judged = counts.solved + counts.partial + counts.offTarget
  if (counts.solved > 0 && counts.solved >= judged - counts.solved) {
    return {
      key: 'mostlySolved',
      values: { solved: counts.solved, recorded: counts.recorded }
    }
  }
  return {
    key: 'mostlyUnfinished',
    values: { solved: counts.solved, recorded: counts.recorded }
  }
}

export function verdictKey(verdict: DrillVerdict): string {
  if (verdict === 'solved') return 'drills.verdictSolved'
  if (verdict === 'partial') return 'drills.verdictPartial'
  return 'drills.verdictOffTarget'
}

/** One scope's settled label; `自己挑` always carries its exact category. */
export function drillScopeLabel(scope: DrillScope, translate: (key: string) => string): string {
  if (scope.mode === 'weak-first') return translate('drills.scopeWeak')
  if (scope.mode === 'all') return translate('drills.scopeAll')
  return `${translate('drills.scopePick')} · ${scope.category ?? ''}`
}

export interface DrillLengthSource {
  chosenLength: number
  actualLength: number
  endedEarly: boolean
  counts: Pick<DrillCounts, 'recorded'>
}

export interface DrillLengthLine {
  key: 'drills.summaryLength' | 'drills.summaryLengthEarly'
  values: Record<string, number>
}

/**
 * The settled length form: `12 选 · 7 题` when the set was capped, and
 * `12 选 · 1 / 7 题` when the round was ended early after one record.
 */
export function drillLengthLine(source: DrillLengthSource): DrillLengthLine {
  if (source.endedEarly) {
    return {
      key: 'drills.summaryLengthEarly',
      values: {
        chosen: source.chosenLength,
        recorded: source.counts.recorded,
        actual: source.actualLength
      }
    }
  }
  return {
    key: 'drills.summaryLength',
    values: { chosen: source.chosenLength, actual: source.actualLength }
  }
}

export function pipStatusKey(status: DrillPipStatus): string {
  if (status === 'solved') return 'drills.verdictSolved'
  if (status === 'partial') return 'drills.verdictPartial'
  if (status === 'offTarget') return 'drills.verdictOffTarget'
  if (status === 'skipped') return 'drills.skippedLabel'
  if (status === 'current') return 'drills.pipCurrent'
  return 'drills.pipFuture'
}
