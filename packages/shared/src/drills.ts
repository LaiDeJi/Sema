import { z } from 'zod'
import { DocumentTimestampSchema } from './documents'
import type { RunFailure } from './run'

/**
 * 专项练习 (docs/design/drill-mode.md).
 *
 * The journal is the only source. An exercise is one `issue` event reduced to
 * one target span inside the immutable stored sentence; the model writes the
 * L1 instruction and judges an answer, but never rewrites the sentence. A
 * round keeps its results in one local session record and writes neither a
 * document nor the journal.
 */
export const DRILL_SCHEMA_VERSION = 1

export const DRILL_SCOPES = ['weak-first', 'all', 'pick'] as const
export type DrillMode = (typeof DRILL_SCOPES)[number]

/**
 * 常错优先 fills from the 8-week top categories, 全部错题 sorts by recency, and
 * 自己挑 is a strict filter on one exact journal category.
 */
export const DrillScopeSchema = z
  .object({
    mode: z.enum(DRILL_SCOPES),
    /** The exact trimmed journal category; only `pick` carries one. */
    category: z.string().trim().min(1).optional()
  })
  .strict()
  .superRefine((scope, ctx) => {
    if (scope.mode === 'pick' && scope.category === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'pick needs its category',
        path: ['category']
      })
    }
    if (scope.mode !== 'pick' && scope.category !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'only pick carries a category',
        path: ['category']
      })
    }
  })
export type DrillScope = z.infer<typeof DrillScopeSchema>

/** The settled 3 / 6 / 12 choice; always capped by distinct sentences. */
export const DRILL_LENGTHS = [3, 6, 12] as const
export type DrillLength = (typeof DRILL_LENGTHS)[number]
export const DRILL_DEFAULT_LENGTH: DrillLength = 6
export const DrillLengthSchema = z.union([z.literal(3), z.literal(6), z.literal(12)])

function isDrillLength(value: unknown): value is DrillLength {
  return (DRILL_LENGTHS as readonly unknown[]).includes(value)
}

/**
 * One journal event reduced to one rewrite exercise. The sentence and span are
 * copied from the event, never re-derived; the instruction names the target in
 * L1 and must not give away `suggestedFix`.
 */
export const DrillExerciseSchema = z
  .object({
    /** The `issue` event this exercise came from; one exercise per event. */
    sourceEventId: z.string().min(1),
    category: z.string().trim().min(1),
    sentence: z.string().min(1),
    /** The target span inside `sentence`; exactly one red mark. */
    targetStart: z.number().int().nonnegative(),
    targetEnd: z.number().int().nonnegative(),
    instructionL1: z.string().trim().min(1),
    filedAt: DocumentTimestampSchema,
    documentId: z.string().min(1),
    documentTitle: z.string().min(1),
    documentKind: z.enum(['free', 'practice']),
    /** `见过 n 次`: non-excluded events sharing this category + quote. */
    seenCount: z.number().int().positive(),
    /** The journal's stored suggestion, revealed only after a judgement or skip. */
    suggestedFix: z.string(),
    /** The original L1 explanation, behind `当时的解释`. */
    explanationL1: z.string()
  })
  .strict()
  .superRefine((exercise, ctx) => {
    if (
      exercise.targetEnd <= exercise.targetStart ||
      exercise.targetEnd > exercise.sentence.length
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'target span must lie inside the sentence',
        path: ['targetEnd']
      })
    }
  })
export type DrillExercise = z.infer<typeof DrillExerciseSchema>

export const DRILL_VERDICTS = ['solved', 'partial', 'offTarget'] as const
export type DrillVerdict = (typeof DRILL_VERDICTS)[number]
export const DrillVerdictSchema = z.enum(DRILL_VERDICTS)

/** Skipped is a record status, never a verdict the model can return. */
export const DRILL_ATTEMPT_STATUSES = ['judged', 'skipped'] as const
export type DrillAttemptStatus = (typeof DRILL_ATTEMPT_STATUSES)[number]

/** What one judging call returns: a verdict plus one L1 note, never a rewrite. */
export const DrillJudgementSchema = z
  .object({
    verdict: DrillVerdictSchema,
    noteL1: z.string().trim().min(1)
  })
  .strict()
export type DrillJudgement = z.infer<typeof DrillJudgementSchema>

function normalizeForComparison(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

/**
 * The local unchanged-answer guard: submitting the original sentence has
 * nothing for the model to judge, so no request is made. Whitespace-only edits
 * do not count as a rewrite.
 */
export function isUnchangedAnswer(sentence: string, answer: string): boolean {
  return normalizeForComparison(sentence) === normalizeForComparison(answer)
}

/**
 * An instruction that names the stored fix turns the task into copying. One
 * character is too common to judge, so the guard only looks at real fixes.
 */
export function instructionNamesFix(instruction: string, suggestedFix: string): boolean {
  const fix = normalizeForComparison(suggestedFix).toLocaleLowerCase()
  if (fix.length < 2) return false
  return normalizeForComparison(instruction).toLocaleLowerCase().includes(fix)
}

/** One judged or skipped exercise in a session record. */
export const DrillAttemptSchema = z
  .object({
    sourceEventId: z.string().min(1),
    category: z.string().trim().min(1),
    /** The sentence as filed with the round; never today's document text. */
    sentence: z.string().min(1),
    targetStart: z.number().int().nonnegative(),
    targetEnd: z.number().int().nonnegative(),
    instructionL1: z.string().trim().min(1),
    filedAt: DocumentTimestampSchema,
    documentTitle: z.string().min(1),
    /** The final answer, exactly as submitted (or the original when skipped). */
    answer: z.string(),
    /** `skipped` is a record status; it never carries a model verdict. */
    status: z.enum(DRILL_ATTEMPT_STATUSES),
    verdict: DrillVerdictSchema.nullable(),
    noteL1: z.string().trim().min(1).nullable(),
    /** True once `当时的解释` was opened for this exercise. */
    hintUsed: z.boolean(),
    suggestedFix: z.string(),
    explanationL1: z.string(),
    answeredAt: DocumentTimestampSchema
  })
  .strict()
  .superRefine((attempt, ctx) => {
    if (attempt.targetEnd <= attempt.targetStart || attempt.targetEnd > attempt.sentence.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'target span must lie inside the sentence',
        path: ['targetEnd']
      })
    }
    if (attempt.status === 'skipped') {
      if (attempt.verdict !== null || attempt.noteL1 !== null) {
        ctx.addIssue({
          code: 'custom',
          message: 'a skip carries no verdict and no note',
          path: ['verdict']
        })
      }
      return
    }
    if (attempt.verdict === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'a judged attempt needs its verdict',
        path: ['verdict']
      })
    }
    if (attempt.noteL1 === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'a judged attempt needs its L1 note',
        path: ['noteL1']
      })
    }
  })
export type DrillAttempt = z.infer<typeof DrillAttemptSchema>

export const DrillCountsSchema = z
  .object({
    solved: z.number().int().nonnegative(),
    partial: z.number().int().nonnegative(),
    offTarget: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    /** How many recorded exercises used `当时的解释`. */
    hinted: z.number().int().nonnegative(),
    /** Judged + skipped: the `已记录 X 题` count. */
    recorded: z.number().int().nonnegative()
  })
  .strict()
export type DrillCounts = z.infer<typeof DrillCountsSchema>

/** The four verdict counts, hint use, and the recorded total. */
export function drillCounts(attempts: readonly DrillAttempt[]): DrillCounts {
  const counts: DrillCounts = {
    solved: 0,
    partial: 0,
    offTarget: 0,
    skipped: 0,
    hinted: 0,
    recorded: attempts.length
  }
  for (const attempt of attempts) {
    if (attempt.status === 'skipped') counts.skipped += 1
    else if (attempt.verdict !== null) counts[attempt.verdict] += 1
    if (attempt.hintUsed) counts.hinted += 1
  }
  return counts
}

/**
 * One round, stored atomically at `profiles/<id>/drills/<sessionId>.json`.
 * `actualLength` is the round's exercise count after capping; `endedEarly`
 * means an early `结束本轮` kept fewer attempts than the round prepared.
 */
export const DrillSessionSchema = z
  .object({
    schemaVersion: z.literal(DRILL_SCHEMA_VERSION),
    id: z.string().min(1),
    profileId: z.string().min(1),
    scope: DrillScopeSchema,
    chosenLength: DrillLengthSchema,
    actualLength: z.number().int().positive(),
    endedEarly: z.boolean(),
    startedAt: DocumentTimestampSchema,
    endedAt: DocumentTimestampSchema,
    /** Every event the round prepared; feeds the journal's `练过 n 次`. */
    sourceEventIds: z.array(z.string().min(1)).min(1),
    counts: DrillCountsSchema,
    attempts: z.array(DrillAttemptSchema)
  })
  .strict()
  .superRefine((session, ctx) => {
    if (session.actualLength > session.chosenLength) {
      ctx.addIssue({
        code: 'custom',
        message: 'the round cannot exceed the chosen length',
        path: ['actualLength']
      })
    }
    if (session.sourceEventIds.length !== session.actualLength) {
      ctx.addIssue({
        code: 'custom',
        message: 'one source event per prepared exercise',
        path: ['sourceEventIds']
      })
    }
    if (new Set(session.sourceEventIds).size !== session.sourceEventIds.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'a round prepares each sentence once',
        path: ['sourceEventIds']
      })
    }
    if (session.attempts.length > session.actualLength) {
      ctx.addIssue({
        code: 'custom',
        message: 'a round cannot record more attempts than exercises',
        path: ['attempts']
      })
    }
    const seen = new Set<string>()
    for (const [index, attempt] of session.attempts.entries()) {
      if (!session.sourceEventIds.includes(attempt.sourceEventId)) {
        ctx.addIssue({
          code: 'custom',
          message: 'an attempt must belong to this round',
          path: ['attempts', index, 'sourceEventId']
        })
      }
      if (seen.has(attempt.sourceEventId)) {
        ctx.addIssue({
          code: 'custom',
          message: 'one attempt per exercise',
          path: ['attempts', index, 'sourceEventId']
        })
      }
      seen.add(attempt.sourceEventId)
    }
    const expected = drillCounts(session.attempts)
    const countsMatch =
      expected.solved === session.counts.solved &&
      expected.partial === session.counts.partial &&
      expected.offTarget === session.counts.offTarget &&
      expected.skipped === session.counts.skipped &&
      expected.hinted === session.counts.hinted &&
      expected.recorded === session.counts.recorded
    if (!countsMatch) {
      ctx.addIssue({
        code: 'custom',
        message: 'stored counts must match the attempts',
        path: ['counts']
      })
    }
    if (session.endedEarly !== session.attempts.length < session.actualLength) {
      ctx.addIssue({
        code: 'custom',
        message: 'endedEarly is true exactly when fewer exercises were recorded',
        path: ['endedEarly']
      })
    }
    if (session.endedAt < session.startedAt) {
      ctx.addIssue({
        code: 'custom',
        message: 'a round cannot end before it starts',
        path: ['endedAt']
      })
    }
  })
export type DrillSession = z.infer<typeof DrillSessionSchema>

/** One history row (#28): everything the list shows, without its attempts. */
export interface DrillSessionSummary {
  id: string
  startedAt: string
  endedAt: string
  scope: DrillScope
  chosenLength: DrillLength
  actualLength: number
  endedEarly: boolean
  counts: DrillCounts
}

export function drillSessionSummary(session: DrillSession): DrillSessionSummary {
  return {
    id: session.id,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    scope: session.scope,
    chosenLength: session.chosenLength,
    actualLength: session.actualLength,
    endedEarly: session.endedEarly,
    counts: session.counts
  }
}

/**
 * The range screen's read for one scope: how many distinct sentences exist,
 * how many excluded events stay out, and the capped round length.
 */
export interface DrillCategoryCount {
  category: string
  count: number
}

export interface DrillPreview {
  scope: DrillScope
  chosenLength: DrillLength
  /** `min(chosenLength, eligible)`; the progress pips and prep copy use it. */
  roundLength: number
  /** Distinct sentences after scope filters, dedupe, and exclusions. */
  eligible: number
  /** Excluded `issue` events the scope would otherwise contain. */
  excluded: number
  /** All-time non-excluded `issue` events; 0 means the blocked empty journal. */
  journalTotal: number
  /** True when fewer distinct sentences than the chosen length. */
  capped: boolean
  /** Every exact category with its all-time non-excluded count, for 自己挑. */
  categories: DrillCategoryCount[]
  /** Completed rounds on this machine: the `练习记录` count. */
  practiceCount: number
}

/** Main → renderer generation state: status only, never partial exercises. */
export const DRILL_GENERATION_STATUSES = [
  'running',
  'ready',
  'empty',
  'cancelled',
  'failed'
] as const
export type DrillGenerationStatus = (typeof DRILL_GENERATION_STATUSES)[number]

export interface DrillGenerationState {
  runId: string
  profileId: string
  status: DrillGenerationStatus
  /** `已准备 n / N`. */
  prepared: number
  total: number
  slow: boolean
  failure: RunFailure | null
  /** The in-memory round once ready. */
  sessionId: string | null
  exercises: DrillExercise[]
}

export const DRILL_JUDGE_STATUSES = [
  'running',
  'judged',
  'unchanged',
  'cancelled',
  'failed'
] as const
export type DrillJudgeStatus = (typeof DRILL_JUDGE_STATUSES)[number]

export interface DrillJudgeState {
  runId: string
  profileId: string
  /** The exercise being judged, so a restored round can reattach the verdict. */
  sourceEventId: string
  status: DrillJudgeStatus
  slow: boolean
  judgement: DrillJudgement | null
  failure: RunFailure | null
}

/**
 * The live round's narrow read for a surface that was left and re-entered.
 * Main keeps the round and any in-flight judge alive; `attempts` holds what has
 * been recorded so far, in exercise order. `judgeRunId` is the run to reattach
 * to while a judge is in flight, and null once that judge settles.
 */
export interface DrillRoundState {
  sessionId: string
  profileId: string
  scope: DrillScope
  chosenLength: DrillLength
  startedAt: string
  exercises: DrillExercise[]
  attempts: DrillAttempt[]
  judgeRunId: string | null
}

/** The model's whole generation output: one L1 instruction per selected event. */
export const DrillGenerationOutputSchema = z
  .object({
    exercises: z.array(
      z
        .object({
          sourceEventId: z.string().min(1),
          instructionL1: z.string().trim().min(1)
        })
        .strict()
    )
  })
  .strict()
  .superRefine((output, ctx) => {
    const ids = output.exercises.map((entry) => entry.sourceEventId)
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'one instruction per source event',
        path: ['exercises']
      })
    }
  })
export type DrillGenerationOutput = z.infer<typeof DrillGenerationOutputSchema>

export const DrillJudgeOutputSchema = DrillJudgementSchema

/** Narrowing helper so IPC payloads and tests share one length check. */
export function parseDrillLength(value: unknown): DrillLength | null {
  return isDrillLength(value) ? value : null
}
