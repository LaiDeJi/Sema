import type { Document, LanguageId, RunStatus, TargetUnit } from '@sema/shared'
import {
  useEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react'
import { useTranslation } from 'react-i18next'
import type { DocumentGate } from '../../lib/documents'
import { Button, buttonVariants } from '../ui/button'
import { StudioIcon } from './studio-icons'
import { VersionMenu } from './version-menu'

export interface TopBarProps {
  document: Document | null
  /** Null while no document is open; the gate drives `获取反馈` only. */
  gate: DocumentGate | null
  onNewDocument: () => void
  /** The run is streaming: the only exit is 取消 and the text is read-only. */
  running: boolean
  /** The marked snapshot is open in the left pane; `回到写作` swaps it out. */
  reviewing: boolean
  /** A saved report is available in the inspector without a model call. */
  reportAvailable: boolean
  /** The version being read; the menu lists every snapshot, newest first. */
  currentVersionId: string | null
  targetLanguage: LanguageId
  onSelectVersion: (versionId: string) => void
  phase: RunStatus
  /** Any settled version exists, so the action reads 重新批改. */
  hasReport: boolean
  onStart: () => void
  onCancel: () => void
  onBackToWriting: () => void
  /** Reopens the saved snapshot without starting another paid run. */
  onViewFeedback: () => void
}

const MENU_ITEM_CLASS =
  'flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-start text-control text-ink-2 transition-colors hover:bg-hover hover:text-ink focus-ring'

export interface MoreActionsMenuItemsProps {
  document: Document | null
  running: boolean
  reviewing: boolean
  reportAvailable: boolean
  currentVersionId: string | null
  targetLanguage: LanguageId
  unit: TargetUnit
  onSelectVersion: (versionId: string) => void
  onBackToWriting: () => void
  onViewFeedback: () => void
  onNewDocument: () => void
  /** Closes the owning menu and restores focus to its trigger. */
  onClose: () => void
}

/** The visible rows of `More actions`; every row carries one line icon. */
export function MoreActionsMenuItems({
  document,
  running,
  reviewing,
  reportAvailable,
  currentVersionId,
  targetLanguage,
  unit,
  onSelectVersion,
  onBackToWriting,
  onViewFeedback,
  onNewDocument,
  onClose
}: MoreActionsMenuItemsProps): JSX.Element {
  const { t } = useTranslation()

  return (
    <>
      {document && !running && reportAvailable && currentVersionId && (
        <div className="min-[761px]:hidden">
          <div className="border-b border-line p-1">
            <VersionMenu
              versions={document.versions}
              currentVersionId={currentVersionId}
              targetLanguage={targetLanguage}
              unit={unit}
              menuItem
              onSelect={(versionId) => {
                onSelectVersion(versionId)
                onClose()
              }}
            />
          </div>
        </div>
      )}

      {running && (
        <p
          role="menuitem"
          aria-disabled="true"
          className="flex w-full items-center gap-2 border-b border-line px-2.5 pb-2 pt-1.5 text-start text-label leading-[1.6] text-ink-3"
        >
          <StudioIcon name="readOnly" className="shrink-0" />
          <span>{t('feedback.readOnlyPill')}</span>
        </p>
      )}

      {!running && reviewing ? (
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM_CLASS}
          onClick={() => {
            // Close the menu (which restores focus to its trigger) before
            // asking the editor to take the caret; otherwise the menu's
            // trigger can win the focus race.
            onClose()
            onBackToWriting()
          }}
        >
          <StudioIcon name="writing" className="shrink-0" />
          <span>{t('actions.backToWriting')}</span>
        </button>
      ) : (
        !running &&
        reportAvailable && (
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM_CLASS}
            onClick={() => {
              onViewFeedback()
              onClose()
            }}
          >
            <StudioIcon name="feedback" className="shrink-0" />
            <span>{t('feedback.viewFeedback')}</span>
          </button>
        )
      )}

      <button
        type="button"
        role="menuitem"
        className={MENU_ITEM_CLASS}
        disabled={running}
        onClick={() => {
          onNewDocument()
          onClose()
        }}
      >
        <StudioIcon name="newDocument" className="shrink-0" />
        <span>{t('documents.new')}</span>
      </button>
    </>
  )
}

/**
 * The studio's own 54px document bar: document identity and studio actions.
 * Level and the connection stay in the rail's foot card.
 *
 * At narrow widths the bar keeps the title, the version selector, one actions
 * menu and the primary action. Secondary actions and the read-only notice live
 * inside that menu instead of competing for a pill; the full-surface review
 * state is rendered by the studio surface, not here.
 */
export function TopBar({
  document,
  gate,
  onNewDocument,
  running,
  reviewing,
  reportAvailable,
  currentVersionId,
  targetLanguage,
  onSelectVersion,
  phase,
  hasReport,
  onStart,
  onCancel,
  onBackToWriting,
  onViewFeedback
}: TopBarProps): JSX.Element {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRootRef = useRef<HTMLDivElement>(null)
  const menuTriggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const kindLabel = document
    ? document.meta.kind === 'practice'
      ? t('doc.practice')
      : t('doc.free')
    : null
  const settledBefore = phase === 'settled' || phase === 'settled-empty' || hasReport
  const primaryLabel = running
    ? t('feedback.cancel')
    : settledBefore
      ? t('feedback.reviewAgain')
      : t('actions.getFeedback')

  useEffect(() => {
    if (!menuOpen) return
    // Opening puts the keyboard on the first usable action.
    const first = menuRef.current?.querySelector<HTMLElement>(
      '[role="menuitem"]:not([aria-disabled="true"]):not([disabled])'
    )
    first?.focus()

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        menuTriggerRef.current?.focus()
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (menuRootRef.current?.contains(event.target as Node)) return
      setMenuOpen(false)
    }
    window.document.addEventListener('keydown', onKeyDown)
    window.document.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.document.removeEventListener('keydown', onKeyDown)
      window.document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [menuOpen])

  function closeMenu(): void {
    setMenuOpen(false)
    menuTriggerRef.current?.focus()
  }

  function menuItems(): HTMLElement[] {
    return [
      ...(menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"]):not([disabled])'
      ) ?? [])
    ]
  }

  function moveFocus(delta: 1 | -1): void {
    const items = menuItems()
    if (items.length === 0) return
    const index = items.findIndex((item) => item === window.document.activeElement)
    const next = index === -1 ? 0 : (index + delta + items.length) % items.length
    items[next]?.focus()
  }

  function onMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    // The narrow-width version menu lives inside this menu; let it own its keys.
    if ((event.target as HTMLElement).closest('[role="menu"]') !== menuRef.current) return
    if (event.key === 'Escape') {
      event.preventDefault()
      // Keep a sibling version menu from also claiming Escape on the document.
      event.stopPropagation()
      closeMenu()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveFocus(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(-1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      menuItems()[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      const items = menuItems()
      items[items.length - 1]?.focus()
    }
  }

  return (
    <header className="flex h-[54px] shrink-0 items-center gap-3 border-b border-line bg-bar px-[18px] max-[760px]:gap-2 max-[760px]:px-3">
      <div className="flex min-w-0 items-baseline gap-[9px]">
        {document && kindLabel ? (
          <>
            <span className="shrink-0 text-control text-ink-2 max-[760px]:hidden">{kindLabel}</span>
            <span className="shrink-0 text-ink-3 opacity-55 max-[760px]:hidden" aria-hidden="true">
              /
            </span>
            <span className="truncate text-control text-ink-2">{document.meta.title}</span>
          </>
        ) : (
          <span className="truncate text-control text-ink-2">{t('shell.navWriting')}</span>
        )}
      </div>

      <div className="max-[760px]:hidden">
        {document && !running && reportAvailable && currentVersionId && (
          <VersionMenu
            versions={document.versions}
            currentVersionId={currentVersionId}
            targetLanguage={targetLanguage}
            unit={document.meta.unit}
            onSelect={onSelectVersion}
          />
        )}
      </div>

      <div className="ms-auto flex shrink-0 items-center gap-[10px]">
        <div ref={menuRootRef} className="relative shrink-0">
          <button
            ref={menuTriggerRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={t('actions.more')}
            className={buttonVariants({ variant: 'outline' })}
            onClick={() => setMenuOpen((value) => !value)}
          >
            <span aria-hidden="true" className="text-control leading-none">
              ⋯
            </span>
            <span className="max-[900px]:hidden">{t('actions.more')}</span>
          </button>

          {menuOpen && (
            <div
              ref={menuRef}
              role="menu"
              aria-label={t('actions.more')}
              className="absolute end-0 top-[calc(100%+6px)] z-40 min-w-[200px] rounded-token border border-line-strong bg-card py-1 shadow-[var(--shadow-menu)]"
              onKeyDown={onMenuKeyDown}
            >
              <MoreActionsMenuItems
                document={document}
                running={running}
                reviewing={reviewing}
                reportAvailable={reportAvailable}
                currentVersionId={currentVersionId}
                targetLanguage={targetLanguage}
                unit={document?.meta.unit ?? 'word'}
                onSelectVersion={onSelectVersion}
                onBackToWriting={onBackToWriting}
                onViewFeedback={onViewFeedback}
                onNewDocument={onNewDocument}
                onClose={closeMenu}
              />
            </div>
          )}
        </div>

        <Button
          disabled={!running && (gate === null || !gate.met)}
          onClick={running ? onCancel : onStart}
        >
          {primaryLabel}
        </Button>
      </div>
    </header>
  )
}
