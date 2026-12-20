import { Button } from '@dfs/ui/components/ui/button'
import { Card } from '@dfs/ui/components/ui/card'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { Undo2 } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { settingsLayoutCopy } from '../../copy/components/settings/settings-layout'
import { useCopy } from '../../lib/language'

export function SettingsSection({
  title,
  headerAction,
  children,
  className,
  ...props
}: Omit<ComponentProps<'section'>, 'title'> & {
  title: ReactNode
  headerAction?: ReactNode
}) {
  return (
    <section data-settings-panel {...props} className={cn('min-w-0 space-y-2', className)}>
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4">
        <h2 className="min-w-0 wrap-anywhere font-semibold text-foreground text-sm">{title}</h2>
        {headerAction ? (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{headerAction}</div>
        ) : null}
      </div>
      <Card className="divide-y divide-border/70 bg-card/60 text-foreground shadow-none before:hidden">{children}</Card>
    </section>
  )
}

export function SettingsRow({
  title,
  description,
  status,
  resetAction,
  control,
  inline = false,
  children,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'title'> & {
  title: ReactNode
  description?: ReactNode
  status?: ReactNode
  resetAction?: ReactNode
  control?: ReactNode
  inline?: boolean
}) {
  return (
    <div
      {...props}
      data-slot="settings-row"
      className={cn('group/settings-row @container/settings-row px-4', children ? 'pt-4 pb-3' : 'py-4', className)}
    >
      <div
        className={cn(
          'flex justify-between gap-3 @min-[32rem]/settings-row:gap-8',
          inline
            ? 'items-center'
            : 'flex-col @min-[32rem]/settings-row:flex-row @min-[32rem]/settings-row:items-center',
        )}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-h-6 items-center gap-1">
            <h3 className="min-w-0 wrap-anywhere font-medium text-foreground text-sm">{title}</h3>
            {resetAction ? <span className="inline-flex shrink-0 items-center">{resetAction}</span> : null}
          </div>
          {description ? (
            <p className="max-w-2xl wrap-anywhere text-muted-foreground text-xs leading-normal">{description}</p>
          ) : null}
          {status ? (
            <div className="space-y-0.5 wrap-anywhere pt-0.5 text-muted-foreground text-xs">{status}</div>
          ) : null}
        </div>
        {control ? (
          <div
            className={cn(
              'flex min-w-0 shrink-0 items-center gap-2 @min-[32rem]/settings-row:max-w-[55%] @min-[32rem]/settings-row:justify-end',
              !inline && 'w-full @min-[32rem]/settings-row:w-auto',
            )}
          >
            {control}
          </div>
        ) : null}
      </div>
      {children}
    </div>
  )
}

export function SettingResetButton({
  label,
  disabled,
  onClick,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
}) {
  const copy = useCopy(settingsLayoutCopy)

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            aria-label={copy.resetLabel(label)}
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation()
              onClick()
            }}
          />
        }
      >
        <Undo2 />
      </TooltipTrigger>
      <TooltipPopup side="top">{copy.reset}</TooltipPopup>
    </Tooltip>
  )
}

export function SettingsPageContainer({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div
      className={cn('mx-auto flex w-full flex-col gap-6 px-4 py-5 md:py-6', wide ? 'max-w-[100rem]' : 'max-w-[50rem]')}
      data-settings-page
    >
      {children}
    </div>
  )
}
