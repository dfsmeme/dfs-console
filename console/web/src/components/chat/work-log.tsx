import { cn } from '@dfs/ui/lib/utils'
import type { ComponentProps, ReactNode } from 'react'

interface RowContent {
  icon?: ReactNode
  iconClassName?: string | undefined
  label: ReactNode
  trailing?: ReactNode
  wrapLabel?: boolean
}

function WorkLogLine({ icon, iconClassName, label, trailing, wrapLabel }: RowContent) {
  return (
    <div
      className={cn('flex min-h-6 min-w-0 gap-1.5 text-sm leading-relaxed', wrapLabel ? 'items-start' : 'items-center')}
    >
      <div className={cn('flex min-w-0 flex-1 gap-1.5', wrapLabel ? 'items-start' : 'items-center')}>
        {icon ? (
          <span
            className={cn(
              'flex size-6 shrink-0 items-center justify-center text-muted-foreground [&_svg:not([class*=size-])]:size-4 [&_svg]:stroke-2',
              iconClassName,
            )}
          >
            {icon}
          </span>
        ) : null}
        <div
          className={cn(
            'min-w-0 flex-1 text-muted-foreground dark:text-foreground/70',
            wrapLabel ? 'py-0.5' : 'truncate [&_*]:whitespace-nowrap',
          )}
        >
          {label}
        </div>
      </div>
      {trailing}
    </div>
  )
}

const ROW_CLASS_NAME =
  'relative -ms-1.5 w-[calc(100%+--spacing(1.5))] min-w-0 rounded-md px-0.5 py-0 text-left transition-colors'

export function WorkLogButton({
  icon,
  iconClassName,
  label,
  trailing,
  wrapLabel = false,
  className,
  ...buttonProps
}: RowContent & Omit<ComponentProps<'button'>, 'style' | 'children'>) {
  return (
    <button
      {...buttonProps}
      type="button"
      className={cn(
        ROW_CLASS_NAME,
        'cursor-pointer hover:bg-foreground/5 data-panel-open:font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        className,
      )}
    >
      <WorkLogLine icon={icon} iconClassName={iconClassName} label={label} trailing={trailing} wrapLabel={wrapLabel} />
    </button>
  )
}

export function WorkLogRow({
  icon,
  iconClassName,
  label,
  trailing,
  wrapLabel = false,
  className,
  children,
  ...rowProps
}: RowContent & Omit<ComponentProps<'div'>, 'style'>) {
  return (
    <div {...rowProps} className={cn(ROW_CLASS_NAME, className)}>
      <WorkLogLine icon={icon} iconClassName={iconClassName} label={label} trailing={trailing} wrapLabel={wrapLabel} />
      {children}
    </div>
  )
}

export function WorkLogDetails({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2 pt-1 pb-2 text-xs @min-[28rem]/messages:ms-5.5', className)}>
      {children}
    </div>
  )
}
