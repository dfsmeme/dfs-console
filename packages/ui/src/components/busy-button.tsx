import { cn } from '../lib/utils'
import { Button, type ButtonProps } from './ui/button'
import { Spinner } from './ui/spinner'

const STILL: Record<NonNullable<ButtonProps['variant']>, string> = {
  default: 'aria-disabled:hover:bg-primary',
  destructive: 'aria-disabled:hover:bg-destructive',
  'destructive-outline':
    'aria-disabled:hover:border-input aria-disabled:hover:bg-popover dark:aria-disabled:hover:bg-input/32',
  ghost: 'aria-disabled:hover:bg-transparent',
  link: 'aria-disabled:hover:no-underline',
  outline: 'aria-disabled:hover:bg-popover dark:aria-disabled:hover:bg-input/32',
  secondary: 'aria-disabled:hover:bg-secondary',
}

export function BusyButton({
  loading = false,
  disabled = false,
  variant,
  className,
  tabIndex,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const off = loading || disabled
  return (
    <Button
      {...props}
      variant={variant}
      className={cn(
        'aria-disabled:cursor-default aria-disabled:opacity-64 aria-disabled:shadow-none aria-disabled:before:shadow-none',
        STILL[variant ?? 'default'],
        className,
      )}
      tabIndex={off ? -1 : tabIndex}
      aria-disabled={off || undefined}
      data-loading={loading ? '' : undefined}
      onClick={off ? undefined : onClick}
    >
      {children}
      {loading ? <Spinner className="pointer-events-none absolute" data-slot="button-loading-indicator" /> : null}
    </Button>
  )
}
