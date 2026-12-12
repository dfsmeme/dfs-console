import { CircleAlert, Pin } from 'lucide-react'
import { cn } from '../lib/utils'

export type StatusKind = 'waiting' | 'failed' | 'running' | 'unseen' | 'pinned'

export const STATUS_ORDER: readonly StatusKind[] = ['waiting', 'failed', 'running', 'unseen', 'pinned']

export const STATUS_TONE: Record<StatusKind, string> = {
  waiting: 'bg-warning',
  failed: 'bg-destructive',
  running: 'bg-muted-foreground',
  unseen: 'bg-info',
  pinned: 'bg-muted-foreground',
}

export function StatusMark({
  kind,
  label,
  dot = false,
  className,
}: {
  kind: StatusKind
  label: string
  dot?: boolean
  className?: string
}) {
  const common = { role: 'img' as const, 'aria-label': label, 'data-status-mark': kind }
  if (dot || kind === 'waiting' || kind === 'unseen') {
    return (
      <span
        {...common}
        className={cn(
          'shrink-0 rounded-full',
          kind === 'unseen' && !dot ? 'size-1.5' : 'size-2',
          STATUS_TONE[kind],
          className,
        )}
      />
    )
  }
  if (kind === 'failed') {
    return <CircleAlert {...common} className={cn('size-3.5 shrink-0 text-destructive', className)} />
  }
  if (kind === 'running') {
    return (
      <span
        {...common}
        className={cn(
          'size-3 shrink-0 rounded-full border-[1.5px] border-muted-foreground/30 border-t-muted-foreground motion-safe:animate-spin',
          className,
        )}
      />
    )
  }
  return <Pin {...common} className={cn('size-3 shrink-0 text-muted-foreground', className)} />
}
