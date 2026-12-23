import { IconAction } from '@dfs/ui/components/icon-action'
import { Button, type ButtonProps } from '@dfs/ui/components/ui/button'
import type { ReactNode } from 'react'

export function BarAction({
  icon,
  label,
  labelled,
  ...props
}: Omit<ButtonProps, 'children'> & { icon: ReactNode; label: string; labelled: boolean }) {
  if (labelled)
    return (
      <Button size="sm" variant="outline" {...props}>
        {icon}
        {label}
      </Button>
    )
  return (
    <IconAction label={label} variant="outline" {...props}>
      {icon}
    </IconAction>
  )
}
