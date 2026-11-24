import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '../ui/confirm-dialog'

export interface ClearTopicsDialogProps {
  onCancel: () => void
  onConfirm: () => void
}

/**
 * The topic-relevant settings guard: changing level, written variety, or
 * scenarios clears the saved Topics batch. Cancel keeps both settings and batch.
 */
export function ClearTopicsDialog({ onCancel, onConfirm }: ClearTopicsDialogProps): JSX.Element {
  const { t } = useTranslation()
  return (
    <ConfirmDialog
      title={t('settings.topicsEraseTitle')}
      body={t('settings.topicsEraseBody')}
      cancelLabel={t('settings.topicsEraseCancel')}
      confirmLabel={t('settings.topicsEraseConfirm')}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}
