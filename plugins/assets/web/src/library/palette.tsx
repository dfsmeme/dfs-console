import { CommandPanel } from '@dfs/ui/components/ui/command'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { cn } from '@dfs/ui/lib/utils'
import type { ComponentProps, ReactNode } from 'react'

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
