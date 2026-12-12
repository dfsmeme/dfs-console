import type { ReactElement, ReactNode } from 'react'
import { cn } from '../lib/utils'
import { Tooltip, TooltipPopup, TooltipTrigger } from './ui/tooltip'

function isDisabled(element: ReactElement) {
  return Boolean((element.props as { disabled?: unknown }).disabled)
}

export function Hint({
  label,
  side,
  className,
  children,
}: {
  label: ReactNode
  side?: 'top' | 'bottom' | 'left' | 'right'
  className?: string
  children: ReactElement
}) {
  const disabled = isDisabled(children)
  return (
    <Tooltip>
      {disabled ? (
        <TooltipTrigger
          render={<span className={cn('inline-flex', className)} data-slot="disabled-hint" />}
          data-testid="disabled-hint"
        >
          {children}
        </TooltipTrigger>
      ) : (
        <TooltipTrigger render={children} />
      )}
      <TooltipPopup side={side} className="max-w-72 whitespace-pre-line">
        {label}
      </TooltipPopup>
    </Tooltip>
  )
}
