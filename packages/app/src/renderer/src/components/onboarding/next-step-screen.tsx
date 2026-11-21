import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionView } from '@sema/shared'
import { ConnectionSummary } from '../connection/connection-summary'
import { ProviderForm } from '../connection/provider-form'
import { Button } from '../ui/button'

export interface NextStepScreenProps {
  connection: ConnectionView
  onConnectionChange: (connection: ConnectionView) => void
  onOpenStudio: () => void
}

/**
 * Temporary handoff after screen 1 until the profile system (#17) and the rail
 * shell land. It keeps the saved connection visible and the studio reachable.
 */
export function NextStepScreen({
  connection,
  onConnectionChange,
  onOpenStudio
}: NextStepScreenProps): JSX.Element {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)

  if (editing) {
    return (
      <div className="h-full overflow-auto bg-desk">
        <div className="mx-auto w-full max-w-[480px] px-6 pb-[60px] pt-9">
          <p className="mb-[22px] text-[18px] italic">Sema</p>
          <h1 className="mb-2 text-[25px] font-medium tracking-[-0.01em]">
            {t('onboarding.connectTitle')}
          </h1>
          <p className="mb-[22px] text-[12.5px] leading-[1.8] text-ink-3">
            {t('onboarding.connectSub')}
          </p>
          <ProviderForm
            connection={connection}
            advanced={false}
            onSaved={(saved) => {
              onConnectionChange(saved)
              setEditing(false)
            }}
            onCancel={() => setEditing(false)}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full items-center justify-center overflow-auto bg-desk px-6 py-10">
      <div className="w-full max-w-[420px] text-center">
        <p className="mb-3 text-[10.5px] uppercase tracking-[0.08em] text-ink-3">
          {t('nextStep.kicker')}
        </p>
        <h1 className="mb-2.5 text-[27px] font-medium tracking-[-0.01em]">{t('nextStep.title')}</h1>
        <p className="mb-6 text-[13px] leading-[1.8] text-ink-3">{t('nextStep.sub')}</p>
        <div className="text-left">
          <ConnectionSummary connection={connection} onChange={() => setEditing(true)} />
        </div>
        <Button className="mt-6 w-full" onClick={onOpenStudio}>
          {t('nextStep.openStudio')}
        </Button>
      </div>
    </div>
  )
}
