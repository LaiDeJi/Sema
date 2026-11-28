import { describe, expect, it } from 'vitest'
import {
  DRILL_DEFAULT_LENGTH,
  DrillAttemptSchema,
  DrillExerciseSchema,
  DrillGenerationOutputSchema,
  DrillJudgeOutputSchema,
  DrillLengthSchema,
  DrillScopeSchema,
  DrillSessionSchema,
  drillCounts,
  drillSessionSummary,
  instructionNamesFix,
  isUnchangedAnswer,
  type DrillAttempt,
  type DrillRoundState,
  type DrillSession
} from './drills'
import { IPC } from './ipc'

const sentence = 'Yesterday I go to a coffee shop.'
const exercise = {
  sourceEventId: 'e1',
  category: '时态',
  sentence,
  targetStart: 12,
  targetEnd: 14,
  instructionL1: '这一句里的时态不对，只改下划线标出的那一处。',
  filedAt: '2026-11-18T04:00:00.000Z',
  documentId: 'doc1',
  documentTitle: 'A Late Latte',
  documentKind: 'free' as const,
  seenCount: 2,
  suggestedFix: 'went',
  explanationL1: '上周末的事用过去时。'
}

function attempt(overrides: Partial<DrillAttempt> = {}): DrillAttempt {
  return {
    sourceEventId: 'e1',
    category: '时态',
    sentence,
    targetStart: 12,
    targetEnd: 14,
    instructionL1: exercise.instructionL1,
    filedAt: exercise.filedAt,
    documentTitle: exercise.documentTitle,
    answer: 'Yesterday I went to a coffee shop.',
    status: 'judged',
    verdict: 'solved',
    noteL1: '改对了，意思没有变。',
    hintUsed: false,
    suggestedFix: 'went',
    explanationL1: exercise.explanationL1,
    answeredAt: '2026-11-18T04:01:00.000Z',
    ...overrides
  }
}

function session(overrides: Partial<DrillSession> = {}): DrillSession {
  const attempts = overrides.attempts ?? [attempt()]
  return {
    schemaVersion: 1,
    id: 's1',
    profileId: 'p1',
    scope: { mode: 'weak-first' },
    chosenLength: 6,
    actualLength: attempts.length,
    endedEarly: false,
    startedAt: '2026-11-18T04:00:00.000Z',
    endedAt: '2026-11-18T04:05:00.000Z',
    sourceEventIds: attempts.map((entry) => entry.sourceEventId),
    counts: drillCounts(attempts),
    attempts,
    ...overrides
  }
}

describe('DrillScope', () => {
  it('accepts the three scopes and requires a category only for 自己挑', () => {
    expect(DrillScopeSchema.parse({ mode: 'weak-first' })).toEqual({ mode: 'weak-first' })
    expect(DrillScopeSchema.parse({ mode: 'all' })).toEqual({ mode: 'all' })
    expect(DrillScopeSchema.parse({ mode: 'pick', category: '时态' })).toEqual({
      mode: 'pick',
      category: '时态'
    })
    expect(() => DrillScopeSchema.parse({ mode: 'pick' })).toThrow()
    expect(() => DrillScopeSchema.parse({ mode: 'weak-first', category: '时态' })).toThrow()
    expect(() => DrillScopeSchema.parse({ mode: 'pick', category: '  ' })).toThrow()
  })
})

describe('DrillLength', () => {
  it('is exactly 3, 6, or 12, and defaults to 6', () => {
    for (const value of [3, 6, 12]) expect(DrillLengthSchema.parse(value)).toBe(value)
    expect(DrillLengthSchema.safeParse(5).success).toBe(false)
    expect(DRILL_DEFAULT_LENGTH).toBe(6)
  })
})

describe('DrillExercise', () => {
  it('accepts a journal-backed exercise whose span sits inside its sentence', () => {
    expect(DrillExerciseSchema.parse(exercise)).toEqual(exercise)
    expect(sentence.slice(exercise.targetStart, exercise.targetEnd)).toBe('go')
  })

  it('rejects a span outside the immutable sentence', () => {
    expect(() =>
      DrillExerciseSchema.parse({ ...exercise, targetStart: 10, targetEnd: sentence.length + 1 })
    ).toThrow()
    expect(() =>
      DrillExerciseSchema.parse({ ...exercise, targetStart: 14, targetEnd: 12 })
    ).toThrow()
  })
})

describe('the unchanged-answer guard', () => {
  it('treats whitespace-only edits as unchanged, and real edits as changed', () => {
    expect(isUnchangedAnswer('Yesterday I go.', '  Yesterday I go.  ')).toBe(true)
    expect(isUnchangedAnswer('Yesterday I go.', 'Yesterday  I go.')).toBe(true)
    expect(isUnchangedAnswer('Yesterday I go.', 'Yesterday I went.')).toBe(false)
    expect(isUnchangedAnswer('Yesterday I go.', 'Yesterday I Go.')).toBe(false)
  })
})

describe('the instruction guard', () => {
  it('catches an L1 instruction that gives away the stored fix', () => {
    expect(instructionNamesFix('把 go 改成 went。', 'went')).toBe(true)
    expect(instructionNamesFix('时态不对，只改下划线那一处。', 'went')).toBe(false)
    // A one-character fix is too common to judge; leave it alone.
    expect(instructionNamesFix('这里要用 a。', 'a')).toBe(false)
  })
})

describe('DrillJudgement', () => {
  it('has three verdicts, and skipped is not one of them', () => {
    for (const verdict of ['solved', 'partial', 'offTarget']) {
      expect(DrillJudgeOutputSchema.parse({ verdict, noteL1: '好。' })).toEqual({
        verdict,
        noteL1: '好。'
      })
    }
    expect(DrillJudgeOutputSchema.safeParse({ verdict: 'skipped', noteL1: '好。' }).success).toBe(
      false
    )
    expect(DrillJudgeOutputSchema.safeParse({ verdict: 'solved', noteL1: ' ' }).success).toBe(false)
  })
})

describe('DrillGenerationOutput', () => {
  it('wants one instruction per selected event, addressed by source event id', () => {
    expect(
      DrillGenerationOutputSchema.parse({
        exercises: [{ sourceEventId: 'e1', instructionL1: '只改时态。' }]
      })
    ).toEqual({ exercises: [{ sourceEventId: 'e1', instructionL1: '只改时态。' }] })
    expect(
      DrillGenerationOutputSchema.safeParse({ exercises: [{ instructionL1: '只改时态。' }] })
        .success
    ).toBe(false)
  })
})

describe('DrillAttempt', () => {
  it('accepts a judged attempt and a skipped attempt without a verdict', () => {
    expect(DrillAttemptSchema.parse(attempt())).toBeTruthy()
    expect(
      DrillAttemptSchema.parse(
        attempt({ status: 'skipped', verdict: null, noteL1: null, answer: sentence })
      )
    ).toBeTruthy()
  })

  it('rejects a skipped attempt that carries a model verdict', () => {
    expect(DrillAttemptSchema.safeParse(attempt({ status: 'skipped' })).success).toBe(false)
  })

  it('rejects a judged attempt without its L1 note', () => {
    expect(DrillAttemptSchema.safeParse(attempt({ noteL1: null })).success).toBe(false)
    expect(DrillAttemptSchema.safeParse(attempt({ verdict: null })).success).toBe(false)
  })
})

describe('DrillSession', () => {
  it('accepts a settled round and derives its counts', () => {
    const parsed = DrillSessionSchema.parse(session())
    expect(parsed.counts).toEqual({
      solved: 1,
      partial: 0,
      offTarget: 0,
      skipped: 0,
      hinted: 0,
      recorded: 1
    })
    expect(parsed.sourceEventIds).toEqual(['e1'])
  })

  it('accepts an early-ended round that keeps fewer attempts than exercises', () => {
    const early = session({
      chosenLength: 12,
      actualLength: 7,
      endedEarly: true,
      sourceEventIds: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'],
      attempts: [attempt()]
    })
    expect(DrillSessionSchema.parse(early).endedEarly).toBe(true)
  })

  it('rejects a record whose stored counts disagree with its attempts', () => {
    const broken = session()
    broken.counts = { ...broken.counts, solved: 2 }
    expect(DrillSessionSchema.safeParse(broken).success).toBe(false)

    const missingRecorded = session()
    missingRecorded.counts = { ...missingRecorded.counts, recorded: 0 }
    expect(DrillSessionSchema.safeParse(missingRecorded).success).toBe(false)
  })

  it('rejects impossible round shapes', () => {
    expect(DrillSessionSchema.safeParse(session({ actualLength: 0 })).success).toBe(false)
    expect(
      DrillSessionSchema.safeParse(session({ chosenLength: 3, actualLength: 6 })).success
    ).toBe(false)
    expect(DrillSessionSchema.safeParse(session({ endedEarly: true })).success).toBe(false)
    expect(
      DrillSessionSchema.safeParse(
        session({
          actualLength: 2,
          sourceEventIds: ['e1', 'e1'],
          attempts: [attempt(), attempt()]
        })
      ).success
    ).toBe(false)
  })

  it('summarizes the four verdict counts and hint use for history', () => {
    const early = DrillSessionSchema.parse(
      session({
        chosenLength: 12,
        actualLength: 7,
        endedEarly: true,
        sourceEventIds: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'],
        attempts: [attempt({ hintUsed: true })]
      })
    )
    const summary = drillSessionSummary(early)
    expect(summary).toEqual({
      id: 's1',
      startedAt: '2026-11-18T04:00:00.000Z',
      endedAt: '2026-11-18T04:05:00.000Z',
      scope: { mode: 'weak-first' },
      chosenLength: 12,
      actualLength: 7,
      endedEarly: true,
      counts: { solved: 1, partial: 0, offTarget: 0, skipped: 0, hinted: 1, recorded: 1 }
    })

    // The detail view reads the same record: original, answer, reference, judgement.
    expect(early.attempts[0]).toMatchObject({
      sentence,
      targetStart: 12,
      targetEnd: 14,
      answer: 'Yesterday I went to a coffee shop.',
      suggestedFix: 'went',
      status: 'judged',
      verdict: 'solved',
      noteL1: '改对了，意思没有变。'
    })
  })

  it('keeps a capped round distinct from an early-ended one', () => {
    const ids = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7']
    const capped = drillSessionSummary(
      DrillSessionSchema.parse(
        session({
          chosenLength: 12,
          actualLength: 7,
          endedEarly: false,
          sourceEventIds: ids,
          attempts: ids.map((sourceEventId) => attempt({ sourceEventId }))
        })
      )
    )
    expect(capped).toMatchObject({ chosenLength: 12, actualLength: 7, endedEarly: false })
  })
})

describe('drill read contract', () => {
  it('exposes one channel per narrow read plus one judge broadcast', () => {
    expect(IPC.drillsGenerationState).toBe('drills:generationState')
    expect(IPC.drillsRoundState).toBe('drills:roundState')
    expect(IPC.drillsJudgeState).toBe('drills:judgeState')
    expect(IPC.drillsJudgeChanged).toBe('drills:judgeChanged')
    expect(new Set(Object.values(IPC)).size).toBe(Object.values(IPC).length)
  })

  it('carries the live round with its attempts and optional judge run id', () => {
    const state: DrillRoundState = {
      sessionId: 's1',
      profileId: 'p1',
      scope: { mode: 'all' },
      chosenLength: 6,
      startedAt: '2026-11-18T04:00:00.000Z',
      exercises: [exercise],
      attempts: [attempt()],
      judgeRunId: null
    }
    expect(state.attempts).toHaveLength(1)
    expect(state.judgeRunId).toBeNull()
  })
})
