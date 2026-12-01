import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionView } from '@sema/shared'
import { usesFallbackCopy } from '../../lib/languages'
import { preferredScrollBehavior } from '../../lib/motion'
import { ConnectionSummary } from '../connection/connection-summary'
import { ProviderForm } from '../connection/provider-form'
import { LanguagePicker } from './language-picker'
import { StepIndicator } from './step-indicator'
import { Button } from '../ui/button'

export interface OnboardingScreenProps {
  onDone: (connection: ConnectionView) => void
  /** Controlled by App so returning from screen 2 keeps the selected copy. */
  uiLanguage: string
  onUiLanguageChange: (code: string) => void
  /** Present when 返回 comes back from screen 2: open at the saved summary. */
  initialConnection?: ConnectionView | null
}

/**
 * First-run screen 1 — 先连接模型. One 480px column, no skip: nothing in Sema
 * works without a model. It ends at 保存连接 → summary + 下一步.
 */
export function OnboardingScreen({
  onDone,
  uiLanguage,
  onUiLanguageChange,
  initialConnection = null
}: OnboardingScreenProps): JSX.Element {
  const { t } = useTranslation()
  const [connection, setConnection] = useState<ConnectionView | null>(initialConnection)
  const [editing, setEditing] = useState(initialConnection === null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const scrollOnSummaryRef = useRef(false)

  useEffect(() => {
    if (!editing && connection && scrollOnSummaryRef.current) {
      scrollOnSummaryRef.current = false
      summaryRef.current?.scrollIntoView({ block: 'nearest', behavior: preferredScrollBehavior() })
    }
  }, [editing, connection])

  function handleSaved(saved: ConnectionView): void {
    setConnection(saved)
    setEditing(false)
    scrollOnSummaryRef.current = true
  }

  function cancelEditing(): void {
    setEditing(false)
    scrollOnSummaryRef.current = true
  }

  return (
    <div className="quiet-scroll h-full overflow-auto bg-desk">
      <div className="mx-auto flex min-h-full w-full max-w-[480px] flex-col justify-center px-6 pb-[60px] pt-9">
        <div className="mb-[22px] flex items-center justify-between gap-3">
          <p className="text-[18px] italic" translate="no">
            Sema
          </p>
          <LanguagePicker value={uiLanguage} onChange={onUiLanguageChange} />
        </div>

        {usesFallbackCopy(uiLanguage) && (
          <p className="-mt-3.5 mb-[18px] text-micro leading-[1.65] text-ink-3">
            {t('onboarding.uiFallback')}
          </p>
        )}

        <h1 className="mb-2 text-[25px] font-medium tracking-[-0.01em]">
          {t('onboarding.connectTitle')}
        </h1>
        <p className="mb-[22px] text-[12.5px] leading-[1.8] text-ink-3">
          {t('onboarding.connectSub')}
        </p>

        <StepIndicator current={1} />

        {editing || !connection ? (
          <ProviderForm
            connection={connection}
            advanced={false}
            onSaved={handleSaved}
            {...(connection ? { onCancel: cancelEditing } : {})}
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
