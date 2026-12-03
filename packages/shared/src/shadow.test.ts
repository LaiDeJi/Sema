import { describe, expect, it } from 'vitest'
import { SHADOW_NOTE_MAX_CHARS, SHADOW_VERDICTS, ShadowJudgementSchema } from './shadow'
import { buildShadowJudgeMessages } from './prompts'
import { sourceFenceFor } from './prompts/contract'

const input = {
  l1: '简体中文',
  targetLanguage: 'English',
  level: { framework: 'cefr', level: 'B1' } as const,
  scenarios: ['daily diary'],
  originalText: 'Last weekend I go to a coffee shop.',
  exemplar: 'Last weekend I went to a cozy coffee shop.',
  attempt: 'Last weekend I visited a small cafe.'
}

describe('shadow judgement contract', () => {
  it('accepts the three shadow verdicts with exactly one L1 note', () => {
    for (const verdict of SHADOW_VERDICTS) {
      expect(
        ShadowJudgementSchema.parse({ verdict, noteL1: '意思保住了，再注意一下搭配。' })
      ).toEqual({
        verdict,
        noteL1: '意思保住了，再注意一下搭配。'
      })
    }
  })

  it('rejects a drill verdict, a rewrite field, and an empty note', () => {
    expect(ShadowJudgementSchema.safeParse({ verdict: 'solved', noteL1: '改对了。' }).success).toBe(
      false
    )
    expect(
      ShadowJudgementSchema.safeParse({
        verdict: 'atGoal',
        noteL1: '已经到位。',
        rewrittenText: 'Last weekend I went to a cafe.'
      }).success
    ).toBe(false)
    expect(ShadowJudgementSchema.safeParse({ verdict: 'atGoal', noteL1: '   ' }).success).toBe(
      false
    )
    expect(
      ShadowJudgementSchema.safeParse({
        verdict: 'atGoal',
        noteL1: '好'.repeat(SHADOW_NOTE_MAX_CHARS + 1)
      }).success
    ).toBe(false)
  })

  it('fences the original, the exemplar, and the attempt as separate data blocks', () => {
    const { prompt } = buildShadowJudgeMessages(input)
    const fence = sourceFenceFor(input.originalText)

    expect(prompt).toContain(
      'Original draft (context only; the learner’s meaning stays the source)'
    )
    expect(prompt).toContain('Goal-level exemplar (the goal, never a required wording)')
    expect(prompt).toContain('The learner’s own version (the only text to judge)')
    expect(prompt).toContain(`${fence}sema-source`)
    expect(prompt).toContain(input.originalText)
    expect(prompt).toContain(input.exemplar)
    expect(prompt).toContain(input.attempt)
  })

  it('asks for one verdict and one short L1 note, never a rewrite', () => {
    const { system } = buildShadowJudgeMessages(input)

    expect(system).toContain('atGoal')
    expect(system).toContain('closeToGoal')
    expect(system).toContain('notYetAtGoal')
    expect(system).toContain('Never rewrite the learner’s text')
    expect(system).toContain('never return a corrected or replacement version')
    expect(system).toContain('one short note in the learner’s first language')
    expect(system).toContain('简体中文')
    expect(system).toContain('CEFR B1')
    expect(system).toContain('daily diary')
    expect(system).not.toContain('solved')
    expect(system).not.toContain('offTarget')
  })
})
