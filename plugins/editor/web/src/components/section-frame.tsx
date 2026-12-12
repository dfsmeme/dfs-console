import { Frame, FrameHeader, FramePanel } from '@dfs/ui/components/ui/frame'
import { cn } from '@dfs/ui/lib/utils'
import type { ComponentProps } from 'react'

export function SectionFrame({ className, ...props }: ComponentProps<typeof Frame>) {
  return <Frame className={cn('rounded-xl border bg-background p-0', className)} {...props} />
}

export function SectionHeader({ className, ...props }: ComponentProps<typeof FrameHeader>) {
  return (
    <FrameHeader
      className={cn(
        'h-9 shrink-0 flex-row items-center gap-1.5 rounded-t-[calc(var(--radius-xl)-1px)] border-b bg-muted/48 px-3 py-0',
        className,
      )}
      {...props}
    />
  )
}

export function SectionBody({ className, ...props }: ComponentProps<typeof FramePanel>) {
  return (
    <FramePanel
      className={cn('rounded-none border-0 bg-transparent p-3 shadow-none before:hidden', className)}
      {...props}
    />
  )
}
