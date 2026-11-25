import { describe, expect, it } from 'vitest'
import { IME_ENTER_GUARD_MS, isImeCommitEnter } from './editor-ime'

const enter = { key: 'Enter' }

describe('IME Enter guard', () => {
  it('lets a plain Enter through', () => {
    expect(isImeCommitEnter(enter, null, 1_000)).toBe(false)
  })

  it('consumes Enter while composition is active', () => {
    expect(isImeCommitEnter({ ...enter, isComposing: true }, null, 1_000)).toBe(true)
    expect(isImeCommitEnter({ ...enter, keyCode: 229 }, null, 1_000)).toBe(true)
  })

  it('consumes the Enter that immediately follows compositionend', () => {
    expect(isImeCommitEnter(enter, 1_000, 1_000 + IME_ENTER_GUARD_MS - 1)).toBe(true)
  })

  it('lets Enter through once the composition window has passed', () => {
    expect(isImeCommitEnter(enter, 1_000, 1_000 + IME_ENTER_GUARD_MS)).toBe(false)
  })

  it('never consumes another key', () => {
    expect(isImeCommitEnter({ key: 'a' }, 1_000, 1_001)).toBe(false)
  })
})
