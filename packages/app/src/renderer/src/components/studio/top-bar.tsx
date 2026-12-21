import type { Document, LanguageId, TargetUnit } from '@sema/shared'
import {
  useEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react'
import { useTranslation } from 'react-i18next'
import type { StudioWorkspace } from '../../lib/review-session'
import { buttonVariants } from '../ui/button'
import { StudioIcon } from './studio-icons'
import { VersionMenu } from './version-menu'

export interface TopBarProps {
  document: Document | null
  onNewDocument: () => void
  /** The run is streaming: the workspace switch is locked. */
  running: boolean
  /** The version being read; the menu lists every snapshot, newest first. */
  currentVersionId: string | null
  targetLanguage: LanguageId
  onSelectVersion: (versionId: string) => void
  /** The visible workspace; the segmented control selects it explicitly. */
  workspace: StudioWorkspace
  onModeChange: (workspace: StudioWorkspace) => void
  /** 写作: close any report and put the caret back in the live editor. */
  onBackToWriting: () => void
}

const MENU_ITEM_CLASS =
  'flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-start text-control text-ink-2 transition-colors hover:bg-hover hover:text-ink focus-ring'

export interface MoreActionsMenuItemsProps {
  document: Document | null
  running: boolean
  currentVersionId: string | null
  targetLanguage: LanguageId
  unit: TargetUnit
  onSelectVersion: (versionId: string) => void
  onNewDocument: () => void
  /** Closes the owning menu and restores focus to its trigger. */
  onClose: () => void
}

/** The truly secondary rows of `More actions`; every row carries one icon. */
export function MoreActionsMenuItems({
  document,
  running,
  currentVersionId,
  targetLanguage,
  unit,
  onSelectVersion,
  onNewDocument,
  onClose
}: MoreActionsMenuItemsProps): JSX.Element {
  const { t } = useTranslation()

  return (
    <>
      {document && !running && document.versions.length > 0 && currentVersionId && (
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
 * The studio's own 54px document bar: identity, the version control, the
 * workspace switch, and the overflow menu.
 *
 * The visible workspace owns its action and renders it in the workspace itself
 * (docs/adr/0004): Writing in its footer, correctness in the report summary,
 * improvement in its pane. The bar therefore never repeats or chooses one. At
 * narrow widths the version selector moves into the overflow menu.
 */
export function TopBar({
  document,
  onNewDocument,
  running,
  currentVersionId,
  targetLanguage,
  onSelectVersion,
  workspace,
  onModeChange,
  onBackToWriting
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
      <div className="flex min-w-0 flex-1 items-baseline gap-[9px]">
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

      {document && !running && document.versions.length > 0 && currentVersionId && (
        <div className="max-[760px]:hidden">
          <VersionMenu
            versions={document.versions}
            currentVersionId={currentVersionId}
            targetLanguage={targetLanguage}
            unit={document.meta.unit}
            onSelect={onSelectVersion}
          />
        </div>
      )}

      <div className="ms-auto flex shrink-0 items-center gap-[10px]">
        <div
          role="group"
          aria-label={t('feedback.modeGroup')}
          className="flex shrink-0 items-center rounded-token border border-line-strong p-0.5"
        >
          {(['writing', 'correctness', 'improvement', 'model'] as const).map((value) => {
            const active = value === workspace
            const fullLabel =
              value === 'writing'
                ? t('feedback.modeWriting')
                : value === 'correctness'
                  ? t('feedback.modeCorrectness')
                  : value === 'improvement'
                    ? t('feedback.modeImprovement')
                    : t('feedback.modeModelText')
            const shortLabel =
              value === 'writing'
                ? t('feedback.modeWritingShort')
                : value === 'correctness'
                  ? t('feedback.modeCorrectnessShort')
                  : value === 'improvement'
                    ? t('feedback.modeImprovementShort')
                    : t('feedback.modeModelTextShort')
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                data-mode={value}
                aria-label={fullLabel}
                disabled={running}
                className={
                  active
                    ? 'rounded-[5px] bg-hover px-2 py-1 text-micro font-medium text-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-45 max-[760px]:px-1.5'
                    : 'rounded-[5px] px-2 py-1 text-micro text-ink-3 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-45 max-[760px]:px-1.5'
                }
                onClick={() => (value === 'writing' ? onBackToWriting() : onModeChange(value))}
              >
                <span className="max-[760px]:hidden">{fullLabel}</span>
                <span className="min-[761px]:hidden">{shortLabel}</span>
              </button>
            )
          })}
        </div>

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
                currentVersionId={currentVersionId}
                targetLanguage={targetLanguage}
                unit={document?.meta.unit ?? 'word'}
                onSelectVersion={onSelectVersion}
                onNewDocument={onNewDocument}
                onClose={closeMenu}
              />
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
