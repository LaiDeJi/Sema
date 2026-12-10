import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Appearance } from '@sema/shared'

export interface AppearancePickerProps {
  value: Appearance
  /**
   * Persists the choice in main. Resolves true when saved; false means the
   * previous value is still in effect and the picker shows its save line.
   */
  onAppearanceChange: (appearance: Appearance) => Promise<boolean>
}

const OPTIONS: { value: Appearance; labelKey: string }[] = [
  { value: 'system', labelKey: 'appearance.system' },
  { value: 'light', labelKey: 'appearance.light' },
  { value: 'night', labelKey: 'appearance.night' }
]

/**
 * The app-wide Appearance choice (ADR-0008): System / Light / Night as one
 * segmented choice. The hint carries the app-wide scope because the settings
 * section itself is per profile. Save failure keeps the previous value with
 * an inline line, the same rule as the other preference rows.
 */
export function AppearancePicker({
  value,
  onAppearanceChange
}: AppearancePickerProps): JSX.Element {
  const { t } = useTranslation()
  const labelId = useId()
  const hintId = useId()
  const [saveFailed, setSaveFailed] = useState(false)

  function choose(next: Appearance): void {
    if (next === value) return
    setSaveFailed(false)
    void onAppearanceChange(next).then((saved) => {
      if (!saved) setSaveFailed(true)
    })
  }

  return (
    <div>
      <p id={labelId} className="mb-[5px] block text-micro tracking-[0.02em] text-ink-3">
        {t('appearance.label')}
      </p>
      <div
        role="group"
        aria-labelledby={labelId}
        aria-describedby={hintId}
        className="inline-flex max-w-full flex-wrap gap-0.5 rounded-token border border-line bg-card p-[3px]"
      >
        {OPTIONS.map((option) => {
          const selected = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              className={`rounded-token px-2.5 py-1 text-caption transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                selected
                  ? 'bg-accent font-semibold text-accent-ink'
                  : 'text-ink-2 hover:bg-hover hover:text-ink'
              }`}
              onClick={() => choose(option.value)}
            >
              {t(option.labelKey)}
            </button>
          )
        })}
      </div>
      <p id={hintId} className="mt-1.5 text-micro leading-[1.65] text-ink-3">
        {t('appearance.hint')}
      </p>
      {saveFailed && (
        <p role="alert" className="mt-[5px] text-[11px] leading-[1.6] text-feedback">
          {t('appearance.saveFailed')}
        </p>
      )}
    </div>
  )
}
