import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { languageById, levelFor, type ProfileSettings } from '@sema/shared'
import { copyLanguageFor } from '../../lib/languages'
import { Button } from '../ui/button'

export interface InterimShellProps {
  profile: ProfileSettings
  /** One-time handoff toast: 档案已保存 · 全部保存在本机. */
  toast: boolean
  onAddProfile: () => void
}

/**
 * Minimal post-handoff shell. #18 replaces this with the persistent rail and
 * profile popover; until then it proves the handoff, shows the active profile,
 * and exposes the add-profile flow so the entry point can move into the popover.
 */
export function InterimShell({ profile, toast, onAddProfile }: InterimShellProps): JSX.Element {
  const { t } = useTranslation()
  const [showToast, setShowToast] = useState(toast)
  const copy = copyLanguageFor(profile.uiLanguage)
  const labelLanguage = copy === 'zh-CN' ? 'zh' : 'en'
  const level = levelFor(profile.level.framework, profile.level.level)
  const pair = `${languageById(profile.l1).endonym} → ${languageById(profile.targetLanguage).endonym} · ${level.label[labelLanguage]}`
  const comingSoon = t('shell.comingSoon')

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setShowToast(false), 4200)
    return () => window.clearTimeout(timer)
  }, [toast])

  return (
    <div className="flex h-full flex-col bg-desk text-ink">
      <header className="flex h-[54px] shrink-0 items-center gap-3 border-b border-line bg-bar px-[18px]">
        <span className="text-[17px] italic">Sema</span>
        <div className="min-w-0 border-s border-line ps-3">
          <p className="truncate text-[12.5px]">{profile.name}</p>
          <p className="truncate text-[10.5px] text-ink-3">{pair}</p>
        </div>
        <button
          type="button"
          className="ms-auto shrink-0 rounded-token border border-line-strong bg-card px-2.5 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          onClick={onAddProfile}
        >
          {t('shell.newProfile')}
        </button>
      </header>

      <main className="grid min-h-0 flex-1 place-items-center overflow-auto bg-desk px-6 py-10">
        <div className="w-full max-w-[440px] text-center">
          <p className="mb-3 text-[10.5px] uppercase tracking-[0.08em] text-ink-3">
            {t('shell.emptyKicker')}
          </p>
          <h1 className="mb-2.5 text-[27px] font-medium tracking-[-0.01em]">
            {t('shell.emptyTitle')}
          </h1>
          <p className="mb-6 text-[13px] leading-[1.8] text-ink-3">{t('shell.emptySub')}</p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <Button disabled title={comingSoon}>
              {t('shell.emptyNew')}
            </Button>
            <Button variant="outline" disabled title={comingSoon}>
              {t('shell.emptyTopics')}
            </Button>
          </div>
        </div>
      </main>

      {showToast && (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-6"
          role="status"
          aria-live="polite"
        >
          <p className="rounded-token border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-ink shadow-[0_14px_34px_rgba(10,15,10,0.18)]">
            {t('shell.toastSaved')}
          </p>
        </div>
      )}
    </div>
  )
}
