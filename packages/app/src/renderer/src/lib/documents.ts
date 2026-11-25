import type { LanguageId, TargetUnit } from '@sema/shared'
import type { TFunction } from 'i18next'

/** The write-mode practice-minimum gate shared by the docbar and inspector. */
export interface DocumentGate {
  minimum: number
  current: number
  /** Never negative: at or above the minimum there is nothing left to write. */
  remaining: number
  met: boolean
}

export function documentGate(minimum: number, wordCount: number): DocumentGate {
  const current = Math.max(0, Math.trunc(wordCount))
  const remaining = Math.max(0, minimum - current)
  return { minimum, current, remaining, met: current >= minimum }
}

export type UnitLabelKey = 'doc.unit.word' | 'doc.unit.character' | 'doc.unit.characterKo'

/** Korean uses 자, not the Han 字, even though both count characters. */
export function unitLabelKey(targetLanguage: LanguageId, unit: TargetUnit): UnitLabelKey {
  if (unit === 'word') return 'doc.unit.word'
  return targetLanguage === 'ko' ? 'doc.unit.characterKo' : 'doc.unit.character'
}

export function unitLabel(
  t: TFunction,
  targetLanguage: LanguageId,
  unit: TargetUnit,
  count: number
): string {
  return t(unitLabelKey(targetLanguage, unit), { count })
}
