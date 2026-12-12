import { ArrowLeft, ChevronRight, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { sideCopy } from '../copy/components/side'
import { GHOST_ICON_AT_END, GHOST_ICON_AT_START } from '../lib/ghost-edge'
import { useCopy } from '../lib/language'
import { pluginNames } from '../lib/plugin-page'
import { cn } from '../lib/utils'
import { Button } from './ui/button'

export function Side({
  title,
  actions,
  onClose,
  children,
  testId,
}: {
  title: ReactNode
  actions?: ReactNode
  onClose: () => void
  children: ReactNode
  testId: string
}) {
  const copy = useCopy(sideCopy)

  return (
    <section
      className="absolute inset-0 z-20 flex min-h-0 flex-col bg-background @min-[40rem]:static @min-[40rem]:w-(--side-width) @min-[40rem]:shrink-0 @min-[40rem]:border-s"
      data-testid={testId}
    >
      <header className="flex min-h-10 shrink-0 items-center gap-1 border-b px-3 py-0.5">
        <Button
          variant="ghost"
          size="icon-sm"
          className={`${GHOST_ICON_AT_START} @min-[40rem]:hidden`}
          aria-label={copy.back(pluginNames().noun)}
          onClick={onClose}
          data-testid="panel-back"
        >
          <ArrowLeft />
        </Button>
        <h2 className="flex min-w-0 flex-1 items-center gap-1.5 truncate font-medium text-sm">{title}</h2>
        {actions}
        <Button
          variant="ghost"
          size="icon-sm"
          className={`${GHOST_ICON_AT_END} hidden @min-[40rem]:inline-flex`}
          aria-label={copy.collapse}
          onClick={onClose}
        >
          <X />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 pb-[calc(--spacing(3)+var(--board-inset-bottom,0px))]">
        {children}
      </div>
    </section>
  )
}

export function Field({ label, children, extra }: { label: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-h-4 items-center gap-2">
        <span className="min-w-0 flex-1 font-medium text-muted-foreground text-xs">{label}</span>
        {extra}
      </div>
      {children}
    </div>
  )
}

export function Section({
  title,
  meta,
  extra,
  open,
  onToggle,
  children,
  testId,
}: {
  title: string
  meta?: ReactNode
  extra?: ReactNode
  open?: boolean
  onToggle?: () => void
  children: ReactNode
  testId: string
}) {
  const shown = open ?? true
  const heading = (
    <>
      {onToggle ? (
        <ChevronRight
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform', shown && 'rotate-90')}
          aria-hidden="true"
        />
      ) : null}
      <span className="font-semibold text-sm">{title}</span>
      {meta ? <span className="min-w-0 truncate text-muted-foreground text-xs">{meta}</span> : null}
    </>
  )
  return (
    <section className="flex min-w-0 flex-col gap-3 border-t pt-3" data-testid={testId} data-open={shown}>
      <div className="flex min-h-6 items-center gap-2">
        {onToggle ? (
          <button
            type="button"
            className="-mx-1 flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md px-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-expanded={shown}
            onClick={onToggle}
            data-testid={`${testId}-toggle`}
          >
            {heading}
          </button>
        ) : (
          <h3 className="flex min-w-0 flex-1 items-center gap-1.5">{heading}</h3>
        )}
        {shown ? extra : null}
      </div>
      {shown ? children : null}
    </section>
  )
}
