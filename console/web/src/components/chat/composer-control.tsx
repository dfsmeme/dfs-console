import { Button, type ButtonProps } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import type { ComponentType, SVGProps } from 'react'

export type ComposerControlSize = 'sm' | 'xs'

export function ComposerControl({
  className,
  size = 'sm',
  ...props
}: Omit<ButtonProps, 'size'> & { size?: ComposerControlSize }) {
  return (
    <Button
      variant="ghost"
      size={size}
      className={cn(
        'min-w-0 text-foreground/80 hover:text-foreground data-popup-open:bg-accent data-popup-open:text-foreground',
        size === 'xs' ? 'font-normal' : 'px-2',
        className,
      )}
      {...props}
    />
  )
}

export function ComposerControlIcon({
  icon: Icon,
  className,
  size = 'sm',
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>
  className?: string
  size?: ComposerControlSize
}) {
  return <Icon aria-hidden="true" className={cn('shrink-0', size === 'xs' ? 'size-3.5' : 'size-4', className)} />
}
