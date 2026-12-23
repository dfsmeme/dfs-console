import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import type { ComponentProps } from 'react'

export function SoftButton({
  busy = false,
  inactive = busy,
  onClick,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'disabled' | 'loading'> & { inactive?: boolean; busy?: boolean }) {
  return (
    <Button
      {...props}
      aria-disabled={inactive || undefined}
      aria-busy={busy || undefined}
      onClick={inactive ? (event) => event.preventDefault() : onClick}
      className={cn(className, inactive && 'cursor-default opacity-64')}
    >
      {busy ? <Spinner aria-hidden="true" /> : null}
      {children}
    </Button>
  )
}
