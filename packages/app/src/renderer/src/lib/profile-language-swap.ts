import {
  defaultLevelForLanguage,
  targetLanguages,
  type LanguageId,
  type ProfileDraft
} from '@sema/shared'

/**
 * Whether a first language may become the profile's practice language.
 * Derived from the script catalog so RTL targets (Arabic, Hebrew) stay out of
 * v1 without a second hard-coded list.
 */
export function isPracticeLanguage(language: LanguageId): boolean {
  return targetLanguages.some((entry) => entry.id === language)
}

/**
 * Sets the practice language and resets the level to its middle band.
 * Choosing a language and swapping the pair share this one rule; level
 * frameworks differ per language, and a variety belongs to its language, so
 * the new language starts on its default variety (ADR-0001).
 */
export function withTargetLanguage(draft: ProfileDraft, targetLanguage: LanguageId): ProfileDraft {
  const next = { ...draft, targetLanguage, level: defaultLevelForLanguage(targetLanguage) }
  delete next.targetVariety
  return next
}

/**
 * Exchanges the pair and hands the form its next draft: the old practice
 * language becomes the first language, and the level follows the new practice
 * language. Impossible swaps (an L1 that cannot be a target) do nothing.
 */
export function applyLanguageSwap(
  draft: ProfileDraft,
  onDraftChange: (draft: ProfileDraft) => void
): void {
  if (!isPracticeLanguage(draft.l1)) return
  onDraftChange(withTargetLanguage({ ...draft, l1: draft.targetLanguage }, draft.l1))
}
