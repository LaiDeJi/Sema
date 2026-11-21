import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionView } from '@sema/shared'
import i18n from '../../i18n'
import {
  UI_LANGUAGE_OPTIONS,
  copyLanguageFor,
  uiLanguageOption,
  usesFallbackCopy
} from '../../lib/languages'
import { ConnectionSummary } from '../connection/connection-summary'
import { ProviderForm } from '../connection/provider-form'
import { LanguagePicker } from './language-picker'
import { Button } from '../ui/button'

export interface OnboardingScreenProps {
  onDone: (connection: ConnectionView) => void
}

/**
 * First-run screen 1 — 先连接模型. One 480px column, no skip: nothing in Sema
 * works without a model. It ends at 保存连接 → summary + 下一步.
 */
export function OnboardingScreen({ onDone }: OnboardingScreenProps): JSX.Element {
  const { t } = useTranslation()
  const [uiLanguage, setUiLanguage] = useState<string>(UI_LANGUAGE_OPTIONS[0]!.code)
  const [connection, setConnection] = useState<ConnectionView | null>(null)
  const [editing, setEditing] = useState(true)
  const summaryRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!editing && connection) {
      summaryRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  }, [editing, connection])

  function chooseLanguage(code: string): void {
    const option = uiLanguageOption(code)
    setUiLanguage(code)
    void i18n.changeLanguage(copyLanguageFor(code))
    document.documentElement.lang = option.copy
  }

  function handleSaved(saved: ConnectionView): void {
    setConnection(saved)
    setEditing(false)
  }

  return (
    <div className="h-full overflow-auto bg-desk">
      <div className="mx-auto w-full max-w-[480px] px-6 pb-[60px] pt-9">
        <div className="mb-[22px] flex items-center justify-between gap-3">
          <p className="text-[18px] italic">Sema</p>
          <LanguagePicker value={uiLanguage} onChange={chooseLanguage} />
        </div>

        {usesFallbackCopy(uiLanguage) && (
          <p className="-mt-3.5 mb-[18px] text-[10.5px] leading-[1.65] text-ink-3">
            {t('onboarding.uiFallback')}
          </p>
        )}

        <h1 className="mb-2 text-[25px] font-medium tracking-[-0.01em]">
          {t('onboarding.connectTitle')}
        </h1>
        <p className="mb-[22px] text-[12.5px] leading-[1.8] text-ink-3">
          {t('onboarding.connectSub')}
        </p>

        <div
          className="mb-6 flex items-center gap-2.5 text-[11px] text-ink-3"
          aria-label={t('onboarding.stepsAria')}
        >
          <span className="font-medium text-ink">1 {t('onboarding.stepModel')}</span>
          <span className="h-px w-[22px] bg-line-strong" aria-hidden="true" />
          <span>2 {t('onboarding.stepProfile')}</span>
        </div>

        {editing || !connection ? (
          <ProviderForm
            connection={connection}
            advanced={false}
            onSaved={handleSaved}
            {...(connection ? { onCancel: () => setEditing(false) } : {})}
          />
        ) : (
          <div ref={summaryRef}>
            <ConnectionSummary connection={connection} onChange={() => setEditing(true)} />
            <Button className="mt-[22px] w-full" onClick={() => onDone(connection)}>
              {t('onboarding.next')}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
