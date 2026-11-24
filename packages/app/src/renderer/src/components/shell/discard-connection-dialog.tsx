import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '../ui/confirm-dialog'

export interface DiscardConnectionDialogProps {
  onStay: () => void
  onDiscard: () => void
}

/**
 * The unsaved connection edit guard (#30). Cancel stays in the editor; discard
 * leaves Settings and drops the draft.
 */
export function DiscardConnectionDialog({
  onStay,
  onDiscard
}: DiscardConnectionDialogProps): JSX.Element {
  const { t } = useTranslation()
  return (
    <ConfirmDialog
      title={t('settings.discardTitle')}
      body={t('settings.discardBody')}
      cancelLabel={t('settings.discardStay')}
      confirmLabel={t('settings.discardLeave')}
      onCancel={onStay}
      onConfirm={onDiscard}
    />
  )
}
