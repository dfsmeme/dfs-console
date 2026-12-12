import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import type { ReactElement, ReactNode } from 'react'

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
  if (label === null || label === undefined || label === '') return children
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
