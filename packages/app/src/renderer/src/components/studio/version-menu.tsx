import { reviewModeOf, type DocumentVersion, type LanguageId, type TargetUnit } from '@sema/shared'
import {
  useEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react'
import { useTranslation } from 'react-i18next'
import { unitLabel } from '../../lib/documents'
import { copyLanguageFor } from '../../lib/languages'
import { formatReviewedAt, versionLabels } from '../../lib/review'
import { StudioIcon } from './studio-icons'

export interface VersionMenuProps {
  /** Document order, oldest first; the menu reads newest first. */
  versions: readonly DocumentVersion[]
  currentVersionId: string
  targetLanguage: LanguageId
  unit: TargetUnit
  onSelect: (versionId: string) => void
  /** The narrow-width instance is one row of the More actions menu. */
  menuItem?: boolean
}

/**
 * The docbar's `v3 ▾` control (docs/design/feedback-studio.md:128-141).
 *
 * Every row is one self-contained snapshot: `vN · word count · reviewedAt`,
 * with `当前` on the version being read. Selecting swaps the whole review;
 * there is no compare pane and no deletion. The menu is keyboard reachable and
 * Esc returns focus to the trigger.
 */
export function VersionMenu({
  versions,
  currentVersionId,
  targetLanguage,
  unit,
  onSelect,
  menuItem = false
}: VersionMenuProps): JSX.Element | null {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef(new Map<string, HTMLButtonElement>())
  const locale = copyLanguageFor(i18n.language)
  const labels = versionLabels(versions)
  const currentLabel = labels.find((entry) => entry.id === currentVersionId)?.label

  useEffect(() => {
    if (!open) return
    const trigger = triggerRef.current
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
        trigger?.focus()
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current?.contains(event.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    // Opening moves focus to the version being read, so the menu is usable from
    // the keyboard without a tab through every older draft.
    itemRefs.current.get(currentVersionId)?.focus()
  }, [open, currentVersionId])

  if (!currentLabel) return null

  const rows = labels.slice().reverse()

  function closeAndFocusTrigger(): void {
    setOpen(false)
    triggerRef.current?.focus()
  }

  function select(versionId: string): void {
    onSelect(versionId)
    closeAndFocusTrigger()
  }

  function moveFocus(delta: 1 | -1): void {
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])
    ]
    if (items.length === 0) return
    const index = items.findIndex((item) => item === document.activeElement)
    const next = index === -1 ? 0 : (index + delta + items.length) % items.length
    items[next]?.focus()
  }

  function onMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveFocus(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(-1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"]')?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')
      items?.[items.length - 1]?.focus()
    }
  }

  const wordCount = (version: DocumentVersion): string =>
    t('editor.count', {
      amount: version.wordCount,
      unit: unitLabel(t, targetLanguage, unit, version.wordCount)
    })

  return (
    <div
      ref={rootRef}
      className="relative shrink-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        role={menuItem ? 'menuitem' : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('feedback.versionTrigger', { version: currentLabel })}
        className={
          menuItem
            ? 'flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-start text-control tabular-nums text-ink-2 transition-colors hover:bg-hover hover:text-ink focus-ring'
            : 'flex items-center gap-1 rounded px-1.5 py-0.5 text-caption tabular-nums text-ink-2 hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'
        }
        onClick={() => setOpen((value) => !value)}
      >
        {menuItem && <StudioIcon name="versions" className="shrink-0" />}
        <span>{currentLabel}</span>
        <span
          aria-hidden="true"
          className={menuItem ? 'ms-auto text-[9px] text-ink-3' : 'text-[9px] text-ink-3'}
        >
          ▾
        </span>
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t('feedback.versionMenu')}
          className="absolute start-0 top-[calc(100%+6px)] z-20 max-h-[min(420px,60vh)] w-[280px] max-w-[calc(100vw-32px)] overflow-y-auto rounded-token border border-line-strong bg-card py-1 shadow-[var(--shadow-menu)]"
          onKeyDown={onMenuKeyDown}
        >
          {rows.map((row) => {
            const version = versions.find((entry) => entry.id === row.id)
            if (!version) return null
            const current = row.id === currentVersionId
            return (
              <button
                key={row.id}
                ref={(element) => {
                  if (element) itemRefs.current.set(row.id, element)
                  else itemRefs.current.delete(row.id)
                }}
                type="button"
                role="menuitemradio"
                aria-checked={current}
                aria-current={current ? 'true' : undefined}
                className={
                  current
                    ? 'flex w-full items-center gap-2 bg-hover px-3 py-1.5 text-start focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent'
                    : 'flex w-full items-center gap-2 px-3 py-1.5 text-start hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent'
                }
                onClick={() => select(row.id)}
              >
                <StudioIcon name="version" className="shrink-0 text-ink-3" />
                <span className="shrink-0 text-caption font-medium tabular-nums text-ink-2">
                  {row.label}
                </span>
                <span className="shrink-0 rounded-full border border-line px-1.5 py-px text-[9px] text-ink-3">
                  {reviewModeOf(version) === 'improvement'
                    ? t('feedback.modeImprovementShort')
                    : t('feedback.modeCorrectnessShort')}
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] tabular-nums text-ink-3">
                  · {wordCount(version)} · {formatReviewedAt(version.reviewedAt, locale)}
                </span>
                {current && (
                  <span className="shrink-0 rounded-full border border-line-strong px-1.5 py-px text-[9.5px] text-ink-3">
                    {t('feedback.versionCurrent')}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
