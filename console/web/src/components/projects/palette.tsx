import { Button } from '@dfs/ui/components/ui/button'
import { CommandDialog, CommandDialogPopup, CommandFooter, CommandPanel } from '@dfs/ui/components/ui/command'
import { DialogTitle } from '@dfs/ui/components/ui/dialog'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@dfs/ui/components/ui/input-group'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowDown, ArrowLeft, ArrowUp } from 'lucide-react'
import { type ComponentProps, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { KbdHint, KEY_HINTS_HIDDEN } from '@/components/key-hint'
import { paletteCopy } from '../../copy/components/projects/palette'
import { useCopy } from '../../lib/language'

export function PaletteDialog({
  open,
  onOpenChange,
  title,
  initialFocus,
  wide = false,
  children,
  ...marks
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  initialFocus?: RefObject<HTMLElement | null>
  wide?: boolean
  children: ReactNode
} & { [mark: `data-${string}`]: true | undefined }) {
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandDialogPopup
        initialFocus={initialFocus ?? true}
        className={cn('max-h-full overflow-hidden', wide && 'h-[min(38rem,calc(100dvh-2rem))] max-h-none sm:max-w-3xl')}
        {...marks}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {children}
      </CommandDialogPopup>
    </CommandDialog>
  )
}

export function PaletteInput({
  startAddon,
  accessory,
  className,
  inputRef,
  ...props
}: Omit<ComponentProps<'input'>, 'ref' | 'size'> & {
  startAddon: ReactNode
  accessory?: ReactNode
  inputRef?: RefObject<HTMLInputElement | null>
}) {
  const ownInputRef = useRef<HTMLInputElement>(null)
  const input = inputRef ?? ownInputRef
  const hasAccessory = Boolean(accessory)
  useLayoutEffect(() => {
    const field = input.current
    if (!field || !hasAccessory) return
    if (document.activeElement === field && field.selectionEnd === field.value.length) {
      field.scrollLeft = field.scrollWidth
    }
  }, [hasAccessory, input])
  return (
    <div className="relative px-2.5 py-1.5">
      <InputGroup className="border-transparent! bg-transparent! shadow-none before:hidden has-[input:focus-visible,textarea:focus-visible]:ring-0">
        <InputGroupAddon>{startAddon}</InputGroupAddon>
        <InputGroupInput
          ref={input}
          nativeInput
          size="lg"
          type="text"
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          className={className}
          {...props}
        />
        {accessory ? <InputGroupAddon align="inline-end">{accessory}</InputGroupAddon> : null}
      </InputGroup>
    </div>
  )
}

export function PaletteHeader({
  title,
  description,
  onBack,
}: {
  title: string
  description?: ReactNode
  onBack?: () => void
}) {
  const copy = useCopy(paletteCopy)

  return (
    <div className="flex min-w-0 items-start gap-2 px-4 pt-3.5 pb-1.5">
      {onBack ? (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={copy.back}
          title={copy.back}
          onClick={onBack}
          className="-ms-1 mt-px text-muted-foreground"
        >
          <ArrowLeft />
        </Button>
      ) : null}
      <div className="min-w-0 flex-1">
        <h2 className="font-medium text-foreground text-sm leading-6">{title}</h2>
        {description ? (
          <p className="break-keep wrap-break-word text-muted-foreground text-xs leading-snug">{description}</p>
        ) : null}
      </div>
    </div>
  )
}

export function PalettePanel({
  className,
  panelClassName,
  children,
  ...props
}: ComponentProps<'div'> & { panelClassName?: string }) {
  return (
    <CommandPanel className={cn('flex min-h-0 flex-1 flex-col', panelClassName)}>
      <ScrollArea overscrollContain scrollFade>
        <div className={className} {...props}>
          {children}
        </div>
      </ScrollArea>
    </CommandPanel>
  )
}

export function PaletteGroupLabel({ children }: { children: ReactNode }) {
  return <div className="px-2 py-1.5 font-medium text-muted-foreground text-xs">{children}</div>
}

export function PaletteItem({
  active,
  icon,
  title,
  description,
  trailing,
  onSelect,
  onHover,
}: {
  active: boolean
  icon: ReactNode
  title: ReactNode
  description?: ReactNode
  trailing?: ReactNode
  onSelect: () => void
  onHover?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <div
      ref={ref}
      role="option"
      tabIndex={-1}
      aria-selected={active}
      data-highlighted={active || undefined}
      onMouseDown={(event) => event.preventDefault()}
      onMouseMove={onHover}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onSelect()
      }}
      className="flex min-h-9 cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-base outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground sm:text-sm [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
    >
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-foreground">{title}</span>
        {description ? <span className="truncate text-muted-foreground text-xs">{description}</span> : null}
      </span>
      {trailing}
    </div>
  )
}

export function PaletteFooter({ children }: { children?: ReactNode }) {
  const copy = useCopy(paletteCopy)

  return (
    <CommandFooter className={KEY_HINTS_HIDDEN} data-key-hints>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <KbdHint keys={[<ArrowUp key="up" />, <ArrowDown key="down" />]} label={copy.select} />
        {children}
        <KbdHint keys={['Esc']} label={copy.close} />
      </div>
    </CommandFooter>
  )
}

export function primaryModifierLabel() {
  return /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
}
