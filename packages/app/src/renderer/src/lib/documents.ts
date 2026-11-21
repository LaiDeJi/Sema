/** The write-mode word-target gate shared by the docbar and inspector. */
export interface DocumentGate {
  target: number
  current: number
  /** Never negative: at or above the target there is nothing left to write. */
  remaining: number
  met: boolean
}

export function documentGate(targetWords: number, wordCount: number): DocumentGate {
  const current = Math.max(0, Math.trunc(wordCount))
  const remaining = Math.max(0, targetWords - current)
  return { target: targetWords, current, remaining, met: current >= targetWords }
}
