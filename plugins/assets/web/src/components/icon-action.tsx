import { Button, type ButtonProps } from '@dfs/ui/components/ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import type { ReactNode } from 'react'

export function IconAction({
  label,
  hint = label,
  size = 'icon-sm',
  variant = 'ghost',
  children,
  ...props
}: Omit<ButtonProps, 'children'> & { label: string; hint?: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button size={size} variant={variant} aria-label={label} {...props} />}>
        {children}
      </TooltipTrigger>
      <TooltipPopup>{hint}</TooltipPopup>
    </Tooltip>
  )
}
