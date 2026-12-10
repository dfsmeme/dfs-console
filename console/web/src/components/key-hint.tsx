import type { ComponentProps, ReactNode } from 'react'
import { KbdGroup, Kbd as KbdKey } from '@/components/ui/kbd'
import { cn } from '@/lib/utils'

export const KEY_HINTS_HIDDEN = 'not-pointer-fine:hidden'

export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return <KbdKey className={cn(KEY_HINTS_HIDDEN, className)} {...props} />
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
