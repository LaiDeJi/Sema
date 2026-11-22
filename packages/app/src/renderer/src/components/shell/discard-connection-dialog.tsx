import { useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../ui/button'

export interface DiscardConnectionDialogProps {
  onStay: () => void
  onDiscard: () => void
}

/**
 * The unsaved connection edit guard (#30). It is a small alertdialog over the
 * shell, with 继续编辑 focused first; 放弃 leaves Settings and drops the draft.
 */
export function DiscardConnectionDialog({
  onStay,
  onDiscard
}: DiscardConnectionDialogProps): JSX.Element {
  const { t } = useTranslation()
  const stayRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    stayRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onStay()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onStay])

  return (
    <div
      className="fixed inset-0 z-[300] grid place-items-center bg-ink/20 px-6"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onStay()
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="discard-connection-title"
        className="w-full max-w-[360px] rounded-token border border-line-strong bg-card px-5 py-4 shadow-[0_22px_48px_rgba(10,15,10,0.22)]"
      >
        <h2 id="discard-connection-title" className="text-[14px] font-medium">
          {t('settings.discardTitle')}
        </h2>
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button ref={stayRef} variant="outline" size="sm" onClick={onStay}>
            {t('settings.discardStay')}
          </Button>
          <Button size="sm" onClick={onDiscard}>
            {t('settings.discardLeave')}
          </Button>
        </div>
      </div>
    </div>
  )
}
