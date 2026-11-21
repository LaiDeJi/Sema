import { useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProfileSettings } from '@sema/shared'
import { profileInitials, profileSubline } from '../../lib/shell-display'
import { cn } from '../../lib/utils'

export interface ProfilePopoverProps {
  profiles: readonly ProfileSettings[]
  activeId: string
  /** Profile id being persisted by `profiles.setActive`, if any. */
  switchingId: string | null
  switchError: boolean
  onSwitch: (profile: ProfileSettings) => void
  onClose: () => void
  onAddProfile: () => void
  onOpenConnection: () => void
}

const ROW_CLASS =
  'flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-start text-[13px] text-ink transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-55'

const DISC_CLASS =
  'grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-accent text-[10px] font-medium text-accent-ink'

/**
 * The rail's anchored profile menu: profiles, divider, add-profile and
 * model/connection. Switching happens only here (#2/#3).
 */
export function ProfilePopover({
  profiles,
  activeId,
  switchingId,
  switchError,
  onSwitch,
  onClose,
  onAddProfile,
  onOpenConnection
}: ProfilePopoverProps): JSX.Element {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  const busy = switchingId !== null

  useEffect(() => {
    rootRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
  }, [])

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={t('shell.profilesAria')}
      aria-busy={busy || undefined}
      className="absolute bottom-[calc(100%+6px)] left-1.5 z-40 max-h-[70vh] w-[240px] overflow-y-auto rounded-[6px] border border-line-strong bg-card p-1.5 text-start shadow-[0_16px_40px_rgba(10,15,10,0.2)]"
    >
      <p className="px-2 pb-1 pt-1.5 text-[10.5px] tracking-[0.04em] text-ink-3">
        {t('shell.profilesAria')}
      </p>

      <ul>
        {profiles.map((profile) => {
          const active = profile.id === activeId
          const switching = switchingId === profile.id
          return (
            <li key={profile.id}>
              <button
                type="button"
                aria-current={active ? 'true' : undefined}
                className={cn(ROW_CLASS, active && 'font-medium')}
                onClick={() => onSwitch(profile)}
              >
                <span className={DISC_CLASS} aria-hidden="true">
                  {profileInitials(profile.name)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate">{profile.name}</span>
                  <span className="mt-0.5 block truncate text-[10.5px] font-normal text-ink-3">
                    {profileSubline(profile)}
                  </span>
                </span>
                {switching ? (
                  <span className="ms-auto text-[10.5px] text-ink-3" aria-hidden="true">
                    …
                  </span>
                ) : (
                  active && (
                    <span className="ms-auto text-[11px] text-ink-2" aria-hidden="true">
                      ✓
                    </span>
                  )
                )}
              </button>
            </li>
          )
        })}
      </ul>

      <div className="mx-1.5 my-1.5 h-px bg-line" />

      <button
        type="button"
        disabled={busy}
        className={ROW_CLASS}
        onClick={() => {
          onClose()
          onAddProfile()
        }}
      >
        {t('shell.newProfile')}
      </button>
      <button
        type="button"
        disabled={busy}
        className={ROW_CLASS}
        onClick={() => {
          onClose()
          onOpenConnection()
        }}
      >
        {t('shell.modelConnection')}
      </button>

      {switchError && (
        <p role="alert" className="px-2 pb-1 pt-1.5 text-[11px] leading-[1.6] text-feedback">
          {t('shell.switchFailed')}
        </p>
      )}
    </div>
  )
}
