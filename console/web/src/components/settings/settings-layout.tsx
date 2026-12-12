import { Button } from '@dfs/ui/components/ui/button'
import { Card, CardFrame, CardFrameAction, CardFrameHeader, CardFrameTitle } from '@dfs/ui/components/ui/card'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { Undo2 } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { settingsLayoutCopy } from '../../copy/components/settings/settings-layout'
import { useCopy } from '../../lib/language'

export function SettingsGroup({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="settings-group" {...props} className={cn('relative divide-y text-foreground', className)} />
}

export function SettingsSection({
  title,
  icon,
  headerAction,
  children,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'title'> & {
  title: ReactNode
  icon?: ReactNode
  headerAction?: ReactNode
}) {
  return (
    <CardFrame render={<section />} data-settings-panel {...props} className={className}>
      <CardFrameHeader className="min-h-10 grid-rows-1 gap-y-0 px-4 py-1">
        <CardFrameTitle className="min-w-0">
          <h2 className="flex min-w-0 items-center gap-2">
            {icon}
            {title}
          </h2>
        </CardFrameTitle>
        {headerAction ? (
          <CardFrameAction className="flex min-w-0 items-center justify-end gap-2">{headerAction}</CardFrameAction>
        ) : null}
      </CardFrameHeader>
      <Card>
        <SettingsGroup>{children}</SettingsGroup>
      </Card>
    </CardFrame>
  )
}

export function SettingsRow({
  title,
  description,
  status,
  resetAction,
  control,
  children,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'title'> & {
  title: ReactNode
  description?: ReactNode
  status?: ReactNode
  resetAction?: ReactNode
  control?: ReactNode
}) {
  return (
    <div
      {...props}
      data-slot="settings-row"
      className={cn('group/settings-row @container/settings-row px-4', children ? 'pt-4 pb-3' : 'py-4', className)}
    >
      <div className="flex flex-col gap-3 @min-[32rem]/settings-row:flex-row @min-[32rem]/settings-row:items-center @min-[32rem]/settings-row:justify-between @min-[32rem]/settings-row:gap-8">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-h-6 items-center gap-1">
            <h3 className="font-medium text-foreground text-sm">{title}</h3>
            {resetAction ? <span className="inline-flex shrink-0 items-center">{resetAction}</span> : null}
          </div>
          {description ? (
            <p className="max-w-2xl break-keep wrap-break-word text-muted-foreground text-xs leading-normal">
              {description}
            </p>
          ) : null}
          {status ? (
            <div className="space-y-0.5 break-keep wrap-break-word pt-0.5 text-muted-foreground text-xs">{status}</div>
          ) : null}
        </div>
        {control ? (
          <div className="flex w-full min-w-0 shrink-0 items-center gap-2 @min-[32rem]/settings-row:w-auto @min-[32rem]/settings-row:max-w-[55%] @min-[32rem]/settings-row:justify-end">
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
      className={cn('flex w-full flex-col gap-6 px-4 py-5 md:py-6', wide ? 'max-w-none' : 'max-w-[50rem]')}
      data-settings-page
    >
      {children}
    </div>
  )
}
