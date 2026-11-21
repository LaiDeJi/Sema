import { useEffect, useId, useRef, useState, type JSX, type RefObject } from 'react'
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

/**
 * One picker for the flow: a field button opening a popover list of rows with
 * an optional secondary line and a check. Search is opt-in (language lists).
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
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const labelId = useId()
  const listboxId = useId()
  const selected = options.find((option) => option.value === value)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (open && search) searchRef.current?.focus()
  }, [open, search])

  const normalizedQuery = query.trim().toLowerCase()
  const visibleOptions = normalizedQuery
    ? options.filter((option) =>
        `${option.label} ${option.sub ?? ''}`.toLowerCase().includes(normalizedQuery)
      )
    : options

  function choose(next: string): void {
    onChange(next)
    setOpen(false)
  }

  return (
    <div ref={rootRef} className={cn('relative', compact ? 'shrink-0' : 'block', className)}>
      {!compact && (
        <label id={labelId} className="mb-[5px] block text-[10.5px] tracking-[0.02em] text-ink-3">
          {label}
        </label>
      )}
      <button
        ref={buttonRef}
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
          if (open) {
            setOpen(false)
            return
          }
          setQuery('')
          setOpen(true)
        }}
      >
        <span className="truncate">{selectedLabel ?? selected?.label ?? placeholder ?? ''}</span>
        <span className="text-[10px] text-ink-3" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={label}
          className={cn(
            'absolute top-[calc(100%+4px)] z-30 flex max-h-[250px] w-[288px] max-w-[calc(100vw-48px)] flex-col rounded-[5px] border border-line-strong bg-card p-1.5 shadow-[0_14px_34px_rgba(10,15,10,0.18)]',
            align === 'end' ? 'right-0' : 'left-0'
          )}
        >
          {search && (
            <input
              ref={searchRef}
              className="mb-1 rounded-token border border-line bg-panel px-2 py-1.5 text-[12.5px] text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              value={query}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder ?? label}
              onChange={(event) => setQuery(event.target.value)}
            />
          )}
          <ul className="overflow-auto scrollbar-thin">
            {visibleOptions.map((option) => {
              const isSelected = option.value === value
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={option.disabled}
                    className={cn(
                      'flex w-full items-baseline gap-2 rounded px-2 py-1.5 text-left text-[13px] text-ink hover:bg-hover disabled:cursor-default disabled:opacity-55 disabled:hover:bg-transparent',
                      isSelected && 'font-medium'
                    )}
                    onClick={() => choose(option.value)}
                  >
                    <span className="whitespace-nowrap">{option.label}</span>
                    {option.sub && (
                      <span className="whitespace-nowrap text-[10.5px] text-ink-3">
                        {option.sub}
                      </span>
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
      )}
    </div>
  )
}
