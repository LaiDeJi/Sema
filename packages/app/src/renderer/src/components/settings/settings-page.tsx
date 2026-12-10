import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Appearance, ConnectionView, ProfileSettings } from '@sema/shared'
import type { ConnectionFocus, SettingsSection } from '../../lib/shell'
import { SETTINGS_SECTIONS } from '../../lib/shell'
import { cn } from '../../lib/utils'
import { ConnectionSettingsSection } from './connection-settings'
import { LogsSettingsSection } from './logs-settings'
import { ProfileSettingsSection } from './profile-settings'

export interface SettingsWindowProps {
  profile: ProfileSettings
  connection: ConnectionView | null
  /** `模型与连接…` deep link: the section to land on. */
  pendingSection: SettingsSection | null
  /** `检查连接` target inside that section. */
  connectionFocus: ConnectionFocus | null
  /** The one-shot focus is consumed, so a remount does not repeat it. */
  onConnectionFocusConsumed: () => void
  settingsRequest: number
  /** The shell's active profile and rail card follow a successful preference write. */
  onProfileUpdated: (profile: ProfileSettings) => void
  /** The app-wide Appearance choice (ADR-0008); App owns its persistence. */
  appearance: Appearance
  onAppearanceChange: (appearance: Appearance) => Promise<boolean>
  /** `＋新建档案…`: App returns to this Settings window when the flow finishes. */
  onAddProfile: () => void
  /** `测试连接` and a successful save keep the rail dot and this window in sync. */
  onConnectionChanged: (connection: ConnectionView) => void
  /** Unsaved connection edits guard closing and add-profile. */
  onConnectionDirtyChange: (dirty: boolean) => void
  /** Escape, backdrop click, and the close button all pass through App's guard. */
  onClose: () => void
}

const SECTION_LABEL_KEYS: Record<SettingsSection, string> = {
  profile: 'settings.sectionProfile',
  connection: 'settings.sectionConnection',
  logs: 'settings.sectionLogs'
}

const NAV_CLASS =
  'w-full rounded-token px-2.5 py-2 text-start text-caption text-ink-2 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/**
 * The in-app Settings window: a centered, modal two-pane surface. Paper keeps
 * the visual identity; the shell keeps its underlying surface mounted so a
 * close returns to the exact writing or review state that was open.
 */
export function SettingsWindow({
  profile,
  connection,
  pendingSection,
  connectionFocus,
  onConnectionFocusConsumed,
  settingsRequest,
  onProfileUpdated,
  appearance,
  onAppearanceChange,
  onAddProfile,
  onConnectionChanged,
  onConnectionDirtyChange,
  onClose
}: SettingsWindowProps): JSX.Element {
  const { t } = useTranslation()
  const [active, setActive] = useState<SettingsSection>(pendingSection ?? 'profile')
  const [lastRequest, setLastRequest] = useState(settingsRequest)
  const [version, setVersion] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)

  // A deep link can land while the window is already open; switch tabs in the
  // same render rather than losing the request in an effect.
  if (settingsRequest !== lastRequest) {
    setLastRequest(settingsRequest)
    if (pendingSection) setActive(pendingSection)
  }

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    let mounted = true
    window.sema
      .appInfo()
      .then((info) => {
        if (mounted) setVersion(info.version)
      })
      .catch(() => {
        // The footer's local-data line stands on its own without a version.
      })
    return () => {
      mounted = false
    }
  }, [])

  // The window owns focus while it is open, keeps Tab inside it, and restores
  // the launcher's focus when it closes. Escape goes through App's dirty guard.
  useEffect(() => {
    returnFocusRef.current = document.activeElement as HTMLElement | null
    // Focus the dialog itself first; Tab then reaches the close button and the
    // section navigation without painting a focus ring on an arbitrary action.
    dialogRef.current?.focus()

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const root = dialogRef.current
      if (!root) return
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0)
      if (focusable.length === 0) {
        event.preventDefault()
        root.focus()
        return
      }
      const first = focusable[0]!
      const last = focusable[focusable.length - 1]!
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      returnFocusRef.current?.focus()
    }
  }, [])

  const connectionVisible = active === 'connection'

  return (
    <div
      className="fixed inset-0 z-[120] grid place-items-center bg-scrim/25 p-6 max-[620px]:p-2"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-window-title"
        tabIndex={-1}
        className="flex h-[min(620px,calc(100vh-48px))] w-[min(880px,calc(100vw-48px))] overflow-hidden rounded-[7px] border border-line-strong bg-card shadow-[var(--shadow-dialog)] focus:outline-none max-[620px]:h-[calc(100vh-16px)] max-[620px]:w-[calc(100vw-16px)]"
      >
        <aside className="flex w-[176px] shrink-0 flex-col border-e border-line bg-panel p-2.5 max-[760px]:w-[148px]">
          <h2 id="settings-window-title" className="px-2.5 pb-4 pt-1.5 text-[15px] font-medium">
            {t('shell.navSettings')}
          </h2>

          <nav aria-label={t('settings.windowLabel')} className="flex flex-col gap-0.5">
            {SETTINGS_SECTIONS.map((section) => (
              <button
                key={section}
                type="button"
                aria-current={active === section ? 'page' : undefined}
                className={cn(NAV_CLASS, active === section && 'bg-bar font-medium text-ink')}
                onClick={() => setActive(section)}
              >
                {t(SECTION_LABEL_KEYS[section])}
              </button>
            ))}
          </nav>

          <footer className="mt-auto px-2.5 pb-1 text-[10px] leading-[1.6] text-ink-3">
            <span translate="no">Sema{version ? ` ${version}` : ''}</span>
            <br />
            {t('settings.footer')}
          </footer>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-[54px] shrink-0 items-center justify-between gap-4 border-b border-line px-5 max-[760px]:px-4">
            <div className="min-w-0">
              <p className="truncate text-control font-medium text-ink">
                {t(SECTION_LABEL_KEYS[active])}
              </p>
              <p className="mt-0.5 truncate text-micro text-ink-3">{t('settings.sub')}</p>
            </div>
            <button
              ref={closeRef}
              type="button"
              aria-label={t('settings.close')}
              title={t('settings.close')}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-token text-[17px] text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              onClick={onClose}
            >
              ×
            </button>
          </header>

          <div className="quiet-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 max-[760px]:px-4">
            <div className="mx-auto w-full max-w-[620px] [&_section>h2]:sr-only">
              {/* Keep every section mounted: switching tabs must not discard an
                  unsaved connection draft or reset the form's focus request. */}
              <div hidden={active !== 'profile'}>
                <ProfileSettingsSection
                  profile={profile}
                  onProfileUpdated={onProfileUpdated}
                  appearance={appearance}
                  onAppearanceChange={onAppearanceChange}
                  onAddProfile={onAddProfile}
                />
              </div>
              <div hidden={!connectionVisible}>
                <ConnectionSettingsSection
                  connection={connection}
                  visible={connectionVisible}
                  focus={connectionFocus}
                  request={settingsRequest}
                  onFocusConsumed={onConnectionFocusConsumed}
                  onConnectionChanged={onConnectionChanged}
                  onDirtyChange={onConnectionDirtyChange}
                />
              </div>
              <div hidden={active !== 'logs'}>
                <LogsSettingsSection />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
