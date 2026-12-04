import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useRef, type ReactNode, type RefObject } from 'react'
import { cn } from '@/lib/utils'

// Adapted shadcn/ui dialog composition with the menu's drawer and sheet layouts.
export const DialogTitle = DialogPrimitive.Title
export const DialogDescription = DialogPrimitive.Description
export function Dialog({
  children,
  onClose,
  kind = 'product',
  labelledDescription = false,
  fallbackFocus,
  focusCloseOnOpen = false,
}: {
  children: ReactNode
  onClose(): void
  kind?: 'product' | 'cart' | 'search' | 'categories' | 'confirmation'
  labelledDescription?: boolean
  fallbackFocus?: RefObject<HTMLElement | null>
  focusCloseOnOpen?: boolean
}) {
  const opener = useRef(document.activeElement)
  const closeButton = useRef<HTMLButtonElement>(null)
  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={cn('overlay', kind === 'confirmation' && 'overlay-confirmation')} />
        <DialogPrimitive.Content
          className={cn('dialog', 'dialog-' + kind)}
          {...(kind === 'confirmation' ? { role: 'alertdialog' } : {})}
          {...(!labelledDescription ? { 'aria-describedby': undefined } : {})}
          onOpenAutoFocus={(event) => {
            if (!focusCloseOnOpen || !closeButton.current) return
            event.preventDefault()
            closeButton.current.focus({ preventScroll: true })
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const el = opener.current
            if (el instanceof HTMLElement && el.isConnected) el.focus({ preventScroll: true })
            else (fallbackFocus?.current ?? document.querySelector<HTMLElement>('#cart-trigger'))?.focus({ preventScroll: true })
          }}
        >
          {children}
          <DialogPrimitive.Close ref={closeButton} className="round close-dialog" aria-label="Fechar">
            <X size={20} />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
