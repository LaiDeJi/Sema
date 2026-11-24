import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { languageById, varietiesFor, type LanguageId } from '@sema/shared'
import { Picker, type PickerOption } from './picker'

export interface VarietyPickerProps {
  /** The practice language; the field renders nothing without curated varieties. */
  language: LanguageId
  /** The selected variety id, already defaulted by the caller. */
  value: string | undefined
  onChange: (value: string) => void
  className?: string
}

const HINT_CLASS = 'mt-1.5 text-[10.5px] leading-[1.65] text-ink-3'

/**
 * The written-variety field (ADR-0001): one picker plus its scope hint, shared
 * by onboarding and profile settings. Renders nothing when the language has no
 * curated varieties.
 */
export function VarietyPicker({
  language,
  value,
  onChange,
  className
}: VarietyPickerProps): JSX.Element | null {
  const { t } = useTranslation()
  const varieties = varietiesFor(language)
  if (varieties.length === 0 || value === undefined) return null

  const endonym = languageById(language).endonym
  const options: PickerOption[] = varieties.map((variety) => ({
    value: variety.id,
    label: variety.endonym,
    sub: variety.region
  }))

  return (
    <div className={className}>
      <Picker
        label={t('profile.variety', { language: endonym })}
        value={value}
        options={options}
        onChange={onChange}
      />
      <p className={HINT_CLASS}>{t('profile.varietyHint', { language: endonym })}</p>
    </div>
  )
}
