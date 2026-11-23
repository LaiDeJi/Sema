import { defaultProfileDraft, type ProfileDraft } from '@sema/shared'

/**
 * First-run UI language (#32): the wizard opens in the language the draft's
 * OS-locale rule would pick, so the copy never flips between screens — an
 * en-US machine starts English, a zh-CN machine starts Simplified Chinese.
 */
export function firstRunUiLanguage(osLocale: string): string {
  return defaultProfileDraft(osLocale).uiLanguage
}

/**
 * A draft whose applied copy matches the language the user is looking at.
 * The OS locale still seeds L1, target, and level; only the UI language is
 * the caller's (the wizard's picker choice, or the active profile's language),
 * because entering a form screen must never flip the copy (#32).
 */
export function draftSeededWithUiLanguage(osLocale: string, uiLanguage: string): ProfileDraft {
  return { ...defaultProfileDraft(osLocale), uiLanguage }
}

/**
 * The draft behind 下一步: an existing draft keeps everything but takes the
 * wizard's language, so a picker change made after 返回 is never reverted by
 * the draft's older copy; a missing draft is built from the OS locale.
 */
export function draftForWizardStep(
  draft: ProfileDraft | null,
  osLocale: string,
  uiLanguage: string
): ProfileDraft {
  return draft ? { ...draft, uiLanguage } : draftSeededWithUiLanguage(osLocale, uiLanguage)
}
