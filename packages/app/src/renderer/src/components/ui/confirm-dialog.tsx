import * as AlertDialog from '@radix-ui/react-alert-dialog'
import type { JSX } from 'react'
import { Button } from './button'

export interface ConfirmDialogProps {
  title: string
  body: string
  cancelLabel: string
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}

/**
 * One Radix alert dialog for destructive confirmations. Cancel is first in
 * DOM order, so it owns the initial focus; Escape and outside pointer cancel.
 */
export function ConfirmDialog({
  title,
  body,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm
}: ConfirmDialogProps): JSX.Element {
  return (
    <AlertDialog.Root open>
      <AlertDialog.Overlay className="fixed inset-0 z-[300] bg-scrim/20" onPointerDown={onCancel} />
      <AlertDialog.Content
        aria-modal="true"
        className="fixed left-1/2 top-1/2 z-[301] w-full max-w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-token border border-line-strong bg-card px-5 py-4 shadow-[var(--shadow-dialog)]"
        onEscapeKeyDown={(event) => {
          event.preventDefault()
          onCancel()
        }}
      >
        <AlertDialog.Title className="text-body font-medium">{title}</AlertDialog.Title>
        <AlertDialog.Description className="mt-2 text-caption leading-[1.75] text-ink-2">
          {body}
        </AlertDialog.Description>
        <div className="mt-4 flex items-center justify-end gap-2">
          <AlertDialog.Cancel asChild>
            <Button variant="outline" size="sm" onClick={onCancel}>
              {cancelLabel}
            </Button>
          </AlertDialog.Cancel>
          <AlertDialog.Action asChild>
            <Button size="sm" onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </AlertDialog.Action>
        </div>
      </AlertDialog.Content>
    </AlertDialog.Root>
  )
}
