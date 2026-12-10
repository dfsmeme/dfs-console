import type { ReactNode } from 'react'
import { Button, type ButtonProps } from '@/components/ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/ui/tooltip'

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
