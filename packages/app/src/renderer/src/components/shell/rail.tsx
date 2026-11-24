import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionView, ProfileSettings } from '@sema/shared'
import { SURFACE_DEFINITIONS, type SurfaceId } from '../../lib/shell'
import {
  formatJournalBadge,
  profileInitials,
  profileSubline,
  providerSummary
} from '../../lib/shell-display'
import { cn } from '../../lib/utils'
import { ProfilePopover } from './profile-popover'

export interface RailProps {
  profile: ProfileSettings
  profiles: readonly ProfileSettings[]
  /** Boot/runtime connection view; `connection:changed` keeps it fresh. */
  connection: ConnectionView | null
  activeSurface: SurfaceId
  /** All-time non-excluded `issue` count; shared with the journal header. */
  journalCount: number
  onNavigate: (surface: SurfaceId) => void
  onProfileSwitched: (profile: ProfileSettings) => void
  onAddProfile: () => void
  onOpenConnectionSettings: () => void
  onConnectionChanged: (connection: ConnectionView) => void
}

const ITEM_CLASS =
  'relative flex w-full items-center gap-2 rounded-token py-2 pe-2.5 ps-2 text-start text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent max-[900px]:justify-center max-[900px]:px-1'

const DISC_CLASS =
  'grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-accent text-[11px] font-medium text-accent-ink'

/** Minimal line glyphs for the 64px rail; the accessible name stays the label. */
function RailIcon({ surface }: { surface: SurfaceId }): JSX.Element {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 14 14',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.3,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  }

  switch (surface) {
    case 'writing':
      return (
        <svg {...common}>
          <path d="M11.4 2.6 12 3.2 4.9 10.3l-2.2.4.4-2.2 8.3-5.9Z" />
          <path d="m10.2 3.8 1.1 1.1" />
        </svg>
      )
    case 'history':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="4.5" />
          <path d="M7 4.3v2.9l1.9 1.2" />
        </svg>
      )
    case 'journal':
      return (
        <svg {...common}>
          <path d="M3.2 2.5h4.4a2 2 0 0 1 2 2v7a2 2 0 0 0-2-2H3.2v-7Z" />
          <path d="M12 3.5v7" />
        </svg>
      )
    case 'drills':
      return (
        <svg {...common}>
          <path d="M3 6.2A4 4 0 0 1 7 2.8h4" />
          <path d="m9.4 1.2 1.8 1.6-1.8 1.6" />
          <path d="M11 7.8a4 4 0 0 1-4 3.4H3" />
          <path d="M4.6 12.8 2.8 11.2l1.8-1.6" />
        </svg>
      )
    case 'topics':
      return (
        <svg {...common}>
          <path d="M7 .9 8.2 5 12 6.2 8.2 7.4 7 11.5 5.8 7.4 2 6.2 5.8 5 7 .9Z" />
          <path d="m11.2 10.2.4 1.3 1.3.4-1.3.4-.4 1.3-.4-1.3-1.3-.4 1.3-.4.4-1.3Z" />
        </svg>
      )
    case 'settings':
      return (
        <svg {...common}>
          <path d="M2 4.3h5.2M9.8 4.3H12M2 9.7h2.2M6.8 9.7H12" />
          <circle cx="8.6" cy="4.3" r="1.2" />
          <circle cx="5.4" cy="9.7" r="1.2" />
        </svg>
      )
  }
}

/**
 * The one persistent chrome: 208px rail (64px below 900px), wordmark, five
 * surfaces, and the pinned profile/connection foot card with its popover.
 */
export function Rail({
  profile,
  profiles,
  connection,
  activeSurface,
  journalCount,
  onNavigate,
  onProfileSwitched,
  onAddProfile,
  onOpenConnectionSettings,
  onConnectionChanged
}: RailProps): JSX.Element {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [switchError, setSwitchError] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!cardRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const provider = providerSummary(connection)
  const providerState = provider
    ? provider.verified
      ? t('shell.connectionSaved')
      : t('connection.unverified')
    : t('shell.notConnected')
  const triggerLabel = `${profile.name} · ${profileSubline(profile)} · ${provider ? `${provider.name} · ${providerState}` : providerState}`

  function closeMenu(restoreFocus: boolean): void {
    setMenuOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }

  async function switchProfile(target: ProfileSettings): Promise<void> {
    if (switchingId !== null) return
    if (target.id === profile.id) {
      closeMenu(true)
      return
    }

    setSwitchingId(target.id)
    setSwitchError(false)
    try {
      const switched = await window.sema.profiles.setActive(target.id)
      closeMenu(true)
      onProfileSwitched(switched)
    } catch {
      setSwitchError(true)
    } finally {
      setSwitchingId(null)
    }
  }

  async function verifyConnection(): Promise<void> {
    if (verifying) return
    setVerifying(true)
    try {
      const result = await window.sema.connection.verify()
      onConnectionChanged(result.connection)
    } catch {
      // A failed re-probe leaves the stored stamp and the dot as they were.
    } finally {
      setVerifying(false)
    }
  }

  return (
    <aside
      aria-label={t('shell.navAria')}
      className="flex w-16 shrink-0 flex-col border-e border-line bg-bar px-1.5 pb-3 pt-3.5 min-[900px]:w-[208px] min-[900px]:px-2.5 min-[900px]:pt-4"
    >
      <div className="px-2.5 pb-4 max-[900px]:px-0 max-[900px]:pb-3.5 max-[900px]:text-center">
        <span className="text-[15px] italic min-[900px]:text-[17px]">Sema</span>
      </div>

      <nav className="flex flex-col gap-px">
        {SURFACE_DEFINITIONS.map((surface) => {
          const active = surface.id === activeSurface
          const label = t(surface.labelKey)
          const count = surface.id === 'journal' ? formatJournalBadge(journalCount) : null
          const accessibleLabel = count === null ? label : t('shell.navItemCount', { label, count })

          return (
            <button
              key={surface.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              aria-label={accessibleLabel}
              title={label}
              className={cn(
                ITEM_CLASS,
                active
                  ? 'bg-hover font-medium text-ink'
                  : 'text-ink-2 hover:bg-hover hover:text-ink'
              )}
              onClick={() => onNavigate(surface.id)}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'h-3.5 w-0.5 shrink-0 rounded-full',
                  active ? 'bg-accent' : 'bg-transparent'
                )}
              />
              <span className="hidden shrink-0 max-[900px]:block" aria-hidden="true">
                <RailIcon surface={surface.id} />
              </span>
              <span className="hidden min-[900px]:inline">{label}</span>
              {count !== null && (
                <span
                  aria-hidden="true"
                  className="ms-auto text-[10.5px] tabular-nums text-ink-3 max-[900px]:hidden"
                >
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="flex-1" />

      <div
        ref={cardRef}
        className="relative border-t border-line pt-2.5"
        onBlur={(event) => {
          if (!menuOpen) return
          if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false)
        }}
      >
        <button
          ref={triggerRef}
          type="button"
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          className="flex w-full items-center gap-[9px] rounded-token px-2 py-1.5 text-start text-ink transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent max-[900px]:justify-center max-[900px]:px-0"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span className={DISC_CLASS} aria-hidden="true">
            {profileInitials(profile.name)}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5 max-[900px]:hidden">
            <span className="truncate text-[13px]">{profile.name}</span>
            <span className="truncate text-[10.5px] text-ink-3">{profileSubline(profile)}</span>
          </span>
        </button>

        <div className="mx-2 mt-0.5 ps-[35px] max-[900px]:hidden" aria-live="polite">
          {provider && connection ? (
            provider.verified ? (
              <p className="flex items-center gap-1.5 text-[10.5px] whitespace-nowrap text-ink-3">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                <span className="min-w-0 truncate">
                  {provider.name} · {providerState}
                </span>
              </p>
            ) : (
              <button
                type="button"
                title={t('shell.verifyConnection')}
                disabled={verifying}
                className="-my-1 flex max-w-full items-center gap-1.5 rounded py-1 text-[10.5px] whitespace-nowrap text-ink-3 transition-colors hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-70"
                onClick={() => void verifyConnection()}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full border border-ink-3"
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate">
                  {provider.name} · {verifying ? t('shell.verifying') : providerState}
                </span>
              </button>
            )
          ) : (
            <p className="flex items-center gap-1.5 text-[10.5px] text-ink-3">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full border border-ink-3"
                aria-hidden="true"
              />
              <span className="min-w-0 truncate">{providerState}</span>
            </p>
          )}
        </div>

        {menuOpen && (
          <ProfilePopover
            profiles={profiles}
            activeId={profile.id}
            switchingId={switchingId}
            switchError={switchError}
            onSwitch={(target) => void switchProfile(target)}
            onClose={() => closeMenu(false)}
            onAddProfile={onAddProfile}
            onOpenConnection={onOpenConnectionSettings}
          />
        )}
      </div>
    </aside>
  )
}
