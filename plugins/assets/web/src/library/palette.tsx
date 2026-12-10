import { ArrowDown, ArrowUp } from 'lucide-react'
import { type ComponentProps, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { CommandFooter, CommandPanel } from '@/components/ui/command'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { KbdGroup, Kbd as KbdKey } from '@/components/ui/kbd'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useMediaQuery } from '@/lib/media-query'
import { cn } from '@/lib/utils'
import { paletteCopy } from '../copy/library/palette'
import { useCopy } from '../lib/language'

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
      <InputGroup className="border-transparent! bg-transparent! shadow-none before:hidden has-focus-visible:ring-0">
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

export function PaletteHeader({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2 px-4 pt-3.5 pb-1.5">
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
  onSelect,
  onHover,
}: {
  active: boolean
  icon: ReactNode
  title: ReactNode
  description?: ReactNode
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
    </div>
  )
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <KbdKey className={cn('pointer-coarse:hidden', className)}>{children}</KbdKey>
}

export function KbdHint({ keys, label }: { keys: ReactNode[]; label: ReactNode }) {
  return (
    <KbdGroup className="font-sans">
      {keys.map((key, index) => (
        <Kbd key={String(index)}>{key}</Kbd>
      ))}
      <span>{label}</span>
    </KbdGroup>
  )
}

export function useTouchInput() {
  return useMediaQuery('(pointer: coarse)')
}

export function PaletteFooter({ children }: { children: ReactNode }) {
  const copy = useCopy(paletteCopy)

  const touch = useTouchInput()
  if (touch) return null
  return (
    <CommandFooter>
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
