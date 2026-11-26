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
  /** Lifted to the shell so the title-bar control stays in one place. */
  collapsed: boolean
  onNavigate: (surface: SurfaceId) => void
  onProfileSwitched: (profile: ProfileSettings) => void
  onOpenSettings: () => void
  onConnectionChanged: (connection: ConnectionView) => void
}

/**
 * Nav items stay start-aligned in both rail states. In the collapsed 64px rail
 * the 6px rail padding, 8px item padding, 2px indicator, and 8px gap put the
 * 16px icon's center on the rail's center. Centering the row instead would let
 * the zero-width label/count gaps pull the icon off-center.
 */
const ITEM_CLASS =
  'relative flex w-full items-center gap-2 rounded-token py-2 pe-2.5 ps-2 text-start text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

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
  }
}

/**
 * The one persistent chrome: a manually collapsible 208px/64px rail and five
 * surfaces. The collapse control lives in the shell's title bar; the pinned
 * profile/connection foot card keeps its popover.
 */
export function Rail({
  profile,
  profiles,
  connection,
  activeSurface,
  journalCount,
  collapsed,
  onNavigate,
  onProfileSwitched,
  onOpenSettings,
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
      data-rail=""
      data-collapsed={collapsed ? 'true' : 'false'}
      className={cn(
        'flex shrink-0 flex-col border-e border-line bg-bar pt-3 transition-[width,padding] duration-[var(--rail-motion)] ease-out motion-reduce:transition-none',
        collapsed ? 'w-16 px-1.5' : 'w-[208px] px-2.5 pt-4'
      )}
    >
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
              data-surface={surface.id}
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
              <span className="shrink-0" aria-hidden="true">
                <RailIcon surface={surface.id} />
              </span>
              <span
                className={cn(
                  'overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-[var(--rail-motion)] ease-out motion-reduce:transition-none',
                  collapsed ? 'max-w-0 opacity-0' : 'max-w-[128px] opacity-100'
                )}
              >
                {label}
              </span>
              {count !== null && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'ms-auto overflow-hidden text-[10.5px] whitespace-nowrap tabular-nums text-ink-3 transition-[max-width,opacity] duration-[var(--rail-motion)] ease-out motion-reduce:transition-none',
                    collapsed ? 'max-w-0 opacity-0' : 'max-w-[48px] opacity-100'
                  )}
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
        data-footer="rail"
        className="relative mt-auto flex h-[var(--chrome-footer)] shrink-0 flex-col justify-center border-t border-line"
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
          className={cn(
            'flex w-full items-center gap-[9px] rounded-token py-1 text-start text-ink transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
            collapsed ? 'justify-center px-0' : 'px-2'
          )}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span className={DISC_CLASS} aria-hidden="true">
            {profileInitials(profile.name)}
          </span>
          <span
            className={cn(
              'flex min-w-0 flex-col gap-0.5 overflow-hidden transition-[max-width,opacity] duration-[var(--rail-motion)] ease-out motion-reduce:transition-none',
              collapsed ? 'max-w-0 opacity-0' : 'max-w-[150px] opacity-100'
            )}
          >
            <span className="truncate text-[13px] whitespace-nowrap">{profile.name}</span>
            <span className="truncate text-[10.5px] whitespace-nowrap text-ink-3">
              {profileSubline(profile)}
            </span>
          </span>
        </button>

        <div className={cn('mx-2 ps-[35px]', collapsed && 'hidden')} aria-live="polite">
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
            onOpenSettings={onOpenSettings}
          />
        )}
      </div>
    </aside>
  )
}
