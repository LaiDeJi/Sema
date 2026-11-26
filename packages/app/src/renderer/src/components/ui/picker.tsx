import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/utils'

export interface PickerOption {
  value: string
  label: string
  sub?: string
  disabled?: boolean
  badge?: string
}

export interface PickerProps {
  label: string
  value: string
  options: readonly PickerOption[]
  onChange: (value: string) => void
  placeholder?: string
  /** Overrides the trigger text without changing the rows (aliases, descriptors). */
  selectedLabel?: string
  compact?: boolean
  search?: boolean
  searchPlaceholder?: string
  align?: 'start' | 'end'
  className?: string
  invalid?: boolean
  describedBy?: string
  buttonRef?: RefObject<HTMLButtonElement | null>
}

const MENU_GAP = 4
const MENU_MARGIN = 8
const MENU_WIDTH = 288
const MENU_MAX_HEIGHT = 250

function menuPosition(
  trigger: HTMLButtonElement | null,
  menu: HTMLElement | null,
  align: 'start' | 'end'
): CSSProperties {
  if (!trigger) return {}
  const rect = trigger.getBoundingClientRect()
  const width = Math.min(MENU_WIDTH, window.innerWidth - MENU_MARGIN * 2)
  const naturalHeight = menu?.scrollHeight ?? MENU_MAX_HEIGHT
  const spaceBelow = window.innerHeight - rect.bottom - MENU_GAP - MENU_MARGIN
  const spaceAbove = rect.top - MENU_GAP - MENU_MARGIN
  const placeAbove = spaceBelow < Math.min(naturalHeight, 220) && spaceAbove > spaceBelow
  const maxHeight = Math.max(120, Math.min(MENU_MAX_HEIGHT, placeAbove ? spaceAbove : spaceBelow))
  const preferredLeft = align === 'end' ? rect.right - width : rect.left
  const left = Math.min(
    Math.max(MENU_MARGIN, preferredLeft),
    window.innerWidth - width - MENU_MARGIN
  )
  return {
    position: 'fixed',
    left,
    top: placeAbove ? rect.top - MENU_GAP : rect.bottom + MENU_GAP,
    width,
    maxHeight,
    transform: placeAbove ? 'translateY(-100%)' : undefined,
    zIndex: 200
  }
}

/**
 * One picker for the flow: a field button opening a popover list of rows with
 * an optional secondary line and a check. Search is opt-in (language lists).
 * The menu is portalled and fixed-positioned so a scrolling Settings pane can
 * never clip it. Arrow keys, Home, and End move through the listbox; Escape
 * closes it and returns focus to the trigger.
 */
export function Picker({
  label,
  value,
  options,
  onChange,
  placeholder,
  selectedLabel,
  compact = false,
  search = false,
  searchPlaceholder,
  align = 'start',
  className,
  invalid = false,
  describedBy,
  buttonRef
}: PickerProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef(new Map<string, HTMLButtonElement>())
  const openTargetRef = useRef<string | null>(null)
  const labelId = useId()
  const triggerId = useId()
  const listboxId = useId()
  const selected = options.find((option) => option.value === value)

  const normalizedQuery = query.trim().toLowerCase()
  const visibleOptions = normalizedQuery
    ? options.filter((option) =>
        `${option.label} ${option.sub ?? ''}`.toLowerCase().includes(normalizedQuery)
      )
    : options

  function close(restoreFocus = false): void {
    setOpen(false)
    setActiveIndex(0)
    if (restoreFocus) triggerRef.current?.focus()
  }

  function openMenu(target: 'selected' | 'first' | 'last' = 'selected'): void {
    setQuery('')
    const selectedIndex = options.findIndex((option) => option.value === value)
    const targetIndex =
      target === 'first'
        ? 0
        : target === 'last'
          ? Math.max(0, options.length - 1)
          : selectedIndex >= 0
            ? selectedIndex
            : 0
    setActiveIndex(targetIndex)
    openTargetRef.current = options[targetIndex]?.value ?? null
    setMenuStyle(menuPosition(triggerRef.current, null, align))
    setOpen(true)
  }

  function focusOption(index: number): void {
    const option = visibleOptions[index]
    if (!option) return
    setActiveIndex(index)
    optionRefs.current.get(option.value)?.focus()
  }

  function moveActive(delta: -1 | 1): void {
    if (visibleOptions.length === 0) return
    let next = activeIndex
    for (let step = 0; step < visibleOptions.length; step += 1) {
      next = Math.min(visibleOptions.length - 1, Math.max(0, next + delta))
      if (!visibleOptions[next]?.disabled) {
        focusOption(next)
        return
      }
      if ((delta < 0 && next === 0) || (delta > 0 && next === visibleOptions.length - 1)) return
    }
  }

  function moveToEdge(edge: 'first' | 'last'): void {
    if (visibleOptions.length === 0) return
    if (edge === 'first') {
      const index = visibleOptions.findIndex((option) => !option.disabled)
      if (index >= 0) focusOption(index)
      return
    }
    for (let index = visibleOptions.length - 1; index >= 0; index -= 1) {
      if (!visibleOptions[index]?.disabled) {
        focusOption(index)
        return
      }
    }
  }

  function onListKeyDown(event: ReactKeyboardEvent): void {
    if (!open) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveActive(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveActive(-1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      moveToEdge('first')
    } else if (event.key === 'End') {
      event.preventDefault()
      moveToEdge('last')
    }
  }

  function onTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      close(true)
      return
    }
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return
    }
    event.preventDefault()
    if (!open) {
      openMenu(event.key === 'Home' ? 'first' : event.key === 'End' ? 'last' : 'selected')
      return
    }
    if (event.key === 'Home') moveToEdge('first')
    else if (event.key === 'End') moveToEdge('last')
    else moveActive(event.key === 'ArrowDown' ? 1 : -1)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node
      if (rootRef.current?.contains(target) || listboxRef.current?.contains(target)) return
      close()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close(true)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    if (search) {
      searchRef.current?.focus()
      return
    }
    const target = openTargetRef.current
    if (target !== null) optionRefs.current.get(target)?.focus()
  }, [open, search])

  useEffect(() => {
    if (!open) return
    function reposition(): void {
      setMenuStyle(menuPosition(triggerRef.current, listboxRef.current, align))
    }
    reposition()
    const frame = window.requestAnimationFrame(reposition)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [open, align])

  function choose(next: string): void {
    onChange(next)
    close(true)
  }

  const menu = open ? (
    <div
      ref={listboxRef}
      role="dialog"
      aria-label={label}
      style={menuStyle}
      className={cn(
        'flex flex-col overflow-hidden rounded-[5px] border border-line-strong bg-card p-1.5 shadow-[var(--shadow-menu)]',
        align === 'end' ? 'right-auto' : 'left-auto'
      )}
      onKeyDown={onListKeyDown}
    >
      {search && (
        <input
          ref={searchRef}
          type="search"
          name="picker-search"
          className="mb-1 min-w-0 rounded-token border border-line bg-panel px-2 py-1.5 text-[12.5px] text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          value={query}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder ?? label}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              event.stopPropagation()
              moveToEdge('first')
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              event.stopPropagation()
              moveToEdge('last')
            } else if (event.key === 'Home' || event.key === 'End') {
              // Home/End edit the search text; the listbox handles them only
              // when one of its options has focus.
              event.stopPropagation()
            }
          }}
        />
      )}
      <ul
        id={listboxId}
        role="listbox"
        aria-label={label}
        className="min-h-0 flex-1 overflow-auto overscroll-contain"
      >
        {visibleOptions.map((option, index) => {
          const isSelected = option.value === value
          return (
            <li key={option.value}>
              <button
                ref={(element) => {
                  if (element) optionRefs.current.set(option.value, element)
                  else optionRefs.current.delete(option.value)
                }}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                disabled={option.disabled}
                data-active={index === activeIndex ? 'true' : undefined}
                className={cn(
                  'flex w-full items-baseline gap-2 rounded px-2 py-1.5 text-left text-[13px] text-ink transition-colors hover:bg-hover focus:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-default disabled:opacity-55 disabled:hover:bg-transparent',
                  isSelected && 'font-medium'
                )}
                onFocus={() => setActiveIndex(index)}
                onClick={() => choose(option.value)}
              >
                <span className="whitespace-nowrap">{option.label}</span>
                {option.sub && (
                  <span className="whitespace-nowrap text-[10.5px] text-ink-3">{option.sub}</span>
                )}
                {option.disabled && option.badge && (
                  <span className="ml-auto whitespace-nowrap rounded-full border border-line px-[7px] text-[9.5px] text-ink-3">
                    {option.badge}
                  </span>
                )}
                {!option.disabled && isSelected && (
                  <span className="ml-auto text-[11px] text-ink-2" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  ) : null

  return (
    <div ref={rootRef} className={cn('relative', compact ? 'shrink-0' : 'block', className)}>
      {!compact && (
        <label
          id={labelId}
          htmlFor={triggerId}
          className="mb-[5px] block text-[10.5px] tracking-[0.02em] text-ink-3"
        >
          {label}
        </label>
      )}
      <button
        id={triggerId}
        ref={(element) => {
          triggerRef.current = element
          if (buttonRef) buttonRef.current = element
        }}
        type="button"
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-token border bg-card text-left text-ink transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
          invalid ? 'border-feedback-line bg-feedback-soft' : 'border-line-strong',
          compact ? 'px-[9px] py-[5px] text-[11.5px]' : 'px-[11px] py-[9px] text-[14px]'
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-labelledby={compact ? undefined : labelId}
        aria-label={compact ? label : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => {
          if (open) close()
          else openMenu('selected')
        }}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="truncate">{selectedLabel ?? selected?.label ?? placeholder ?? ''}</span>
        <span className="text-[10px] text-ink-3" aria-hidden="true">
          ▾
        </span>
      </button>

      {menu && createPortal(menu, document.body)}
    </div>
  )
}
