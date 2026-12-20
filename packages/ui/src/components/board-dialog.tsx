import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { XIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { boardDialogCopy } from '../copy/components/board-dialog'
import { GHOST_ICON_AT_END } from '../lib/ghost-edge'
import { useHostModal } from '../lib/host'
import { useCopy } from '../lib/language'
import { cn } from '../lib/utils'
import { Button } from './ui/button'
import { Dialog, DialogBackdrop, DialogPortal, DialogViewport } from './ui/dialog'

const WIDTHS = { sm: 'sm:max-w-lg', md: 'sm:max-w-2xl', lg: 'sm:max-w-5xl' } as const

export function BoardDialog({
  open,
  onClose,
  onEscape = onClose,
  title,
  actions,
  width = 'md',
  footer,
  children,
  testId,
  keepMounted = false,
  flush = false,
  onTop = false,
  className,
}: {
  open: boolean
  onClose: () => void
  onEscape?: () => void
  title: ReactNode
  actions?: ReactNode
  width?: keyof typeof WIDTHS
  footer?: ReactNode
  children: ReactNode
  testId: string
  keepMounted?: boolean
  flush?: boolean
  onTop?: boolean
  className?: string
}) {
  const copy = useCopy(boardDialogCopy)

  useHostModal(open, (reason) => (reason === 'escape' ? onEscape() : onClose()))
  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return
        if (details.reason === 'escape-key') onEscape()
        else onClose()
      }}
    >
      <DialogPortal keepMounted={keepMounted}>
        <DialogBackdrop className={cn(onTop && 'z-60')} />
        <DialogViewport className={cn('grid-rows-[1fr_auto_3fr] max-sm:grid-rows-[1fr] max-sm:p-0', onTop && 'z-60')}>
          <DialogPrimitive.Popup
            className={cn(
              'relative row-start-2 flex max-h-full min-h-0 w-full min-w-0 flex-col rounded-2xl border bg-popover text-popover-foreground shadow-lg/5 outline-none transition-[scale,opacity] duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 max-sm:row-start-1 max-sm:h-full max-sm:rounded-none max-sm:border-0',
              WIDTHS[width],
              className,
            )}
            data-testid={testId}
          >
            <header className="flex min-h-12 shrink-0 items-center gap-1 border-b ps-4 pe-2">
              <DialogPrimitive.Title className="min-w-0 flex-1 truncate font-medium text-sm">
                {title}
              </DialogPrimitive.Title>
              {actions}
              <DialogPrimitive.Close
                aria-label={copy.close}
                className={GHOST_ICON_AT_END}
                render={<Button variant="ghost" size="icon-sm" />}
                data-testid="dialog-close"
              >
                <XIcon />
              </DialogPrimitive.Close>
            </header>
            <div className={cn('flex min-h-0 flex-1 flex-col', !flush && 'gap-3 overflow-y-auto p-4')}>{children}</div>
            {footer ? (
              <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-4 py-3">{footer}</footer>
            ) : null}
          </DialogPrimitive.Popup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  )
}
