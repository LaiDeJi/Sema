import { describe, expect, it } from 'vitest'
import {
  studioPrimaryAction,
  studioPrimaryLabelKey,
  type StudioPrimaryState
} from './studio-primary'

const base: StudioPrimaryState = {
  running: false,
  workspace: 'writing',
  hasCorrectnessReport: true,
  hasRefinementReport: true,
  correctnessTextUnchanged: false,
  reviewing: false
}

describe('studio primary action', () => {
  it('cancels only while a run is live', () => {
    expect(studioPrimaryAction({ ...base, running: true })).toBe('cancel')
  })

  it('keeps Writing on Check errors even when refinement is remembered', () => {
    expect(studioPrimaryAction({ ...base, workspace: 'writing' })).toBe('check')
    expect(studioPrimaryLabelKey('check', { ...base, workspace: 'writing' })).toBe(
      'actions.getFeedback'
    )
  })

  it('lets the visible correctness workspace own Check again', () => {
    expect(
      studioPrimaryAction({
        ...base,
        workspace: 'correctness',
        hasRefinementReport: true
      })
    ).toBe('check')
    expect(
      studioPrimaryLabelKey('check', {
        ...base,
        workspace: 'correctness',
        hasCorrectnessReport: true
      })
    ).toBe('feedback.checkAgain')
  })

  it('lets the visible refinement workspace own Generate another model', () => {
    expect(
      studioPrimaryAction({
        ...base,
        workspace: 'refinement',
        hasCorrectnessReport: true
      })
    ).toBe('refine')
    expect(
      studioPrimaryLabelKey('refine', {
        ...base,
        workspace: 'refinement',
        hasRefinementReport: true
      })
    ).toBe('feedback.refineAgain')
  })

  it('opens a matching saved result only inside correctness', () => {
    expect(
      studioPrimaryAction({
        ...base,
        workspace: 'correctness',
        correctnessTextUnchanged: true
      })
    ).toBe('view-result')
    expect(
      studioPrimaryAction({
        ...base,
        workspace: 'writing',
        correctnessTextUnchanged: true
      })
    ).toBe('check')
    expect(
      studioPrimaryAction({
        ...base,
        workspace: 'refinement',
        correctnessTextUnchanged: true
      })
    ).toBe('refine')
  })

  it('never uses view-result while the report is already open', () => {
    expect(
      studioPrimaryAction({
        ...base,
        workspace: 'correctness',
        reviewing: true,
        correctnessTextUnchanged: true
      })
    ).toBe('check')
  })
})
