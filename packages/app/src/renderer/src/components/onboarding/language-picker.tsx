import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { UI_LANGUAGE_OPTIONS, uiLanguageOption } from '../../lib/languages'
import { Picker } from '../ui/picker'

export interface LanguagePickerProps {
  value: string
  onChange: (code: string) => void
}

/** Compact 界面语言 picker in the onboarding header. */
export function LanguagePicker({ value, onChange }: LanguagePickerProps): JSX.Element {
  const { t } = useTranslation()
  const current = uiLanguageOption(value)

  return (
    <Picker
      compact
      align="end"
      label={t('onboarding.uiLanguage')}
      value={value}
      placeholder={current.label}
      options={UI_LANGUAGE_OPTIONS.map((option) => ({
        value: option.code,
        label: option.label,
        sub: option.english
      }))}
      onChange={onChange}
    />
  )
}
