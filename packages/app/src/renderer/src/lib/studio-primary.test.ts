import { describe, expect, it } from 'vitest'
import { studioPrimaryAction, type StudioPrimaryState } from './studio-primary'

const base: StudioPrimaryState = {
  running: false,
  mode: 'correctness',
  hasReport: true,
  correctnessTextUnchanged: false,
  reviewing: false
}

describe('studio primary action', () => {
  it('cancels only while a run is live', () => {
    expect(studioPrimaryAction({ ...base, running: true })).toBe('cancel')
  })

  it('opens a matching saved result without a call when live text is unchanged', () => {
    expect(
      studioPrimaryAction({
        ...base,
        correctnessTextUnchanged: true
      })
    ).toBe('view-result')
  })

  it('starts a check when the text changed or no report exists', () => {
    expect(studioPrimaryAction(base)).toBe('start')
    expect(studioPrimaryAction({ ...base, hasReport: false })).toBe('start')
  })

  it('never uses view-result while the report is already open or for refinement', () => {
    expect(
      studioPrimaryAction({
        ...base,
        reviewing: true,
        correctnessTextUnchanged: true
      })
    ).toBe('start')
    expect(
      studioPrimaryAction({
        ...base,
        mode: 'refinement',
        correctnessTextUnchanged: true
      })
    ).toBe('start')
  })
})
