import { cn } from '@dfs/ui/lib/utils'
import { WandSparkles } from 'lucide-react'
import { useState } from 'react'
import { effectCoverUrl } from '@/effects/api'
import type { ShelfItem } from './shelf'
import { ShownCover } from './shown-cover'

export function EffectCover({ url, iconClassName = 'size-6' }: { url: string | null; iconClassName?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!url || failed === url)
    return <WandSparkles className={cn(iconClassName, 'text-muted-foreground/64')} aria-hidden="true" data-no-cover />
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      draggable={false}
      className="size-full object-contain"
      data-effect-cover
      onError={() => setFailed(url)}
    />
  )
}

export function ShelfVisual({ item, small = false }: { item: ShelfItem; small?: boolean }) {
  const icon = small ? 'size-4' : 'size-6'
  return (
    <span className="flex size-full items-center justify-center">
      {item.type === 'style' ? (
        <ShownCover style={item} iconClassName={icon} />
      ) : (
        <EffectCover
          url={item.cover ? effectCoverUrl(item.id, { version: null }, item.version) : null}
          iconClassName={icon}
        />
      )}
    </span>
  )
}

export function ColorDots({
  colors,
  limit = 8,
  className,
}: {
  colors: readonly string[]
  limit?: number
  className?: string
}) {
  return (
    <span className={cn('flex items-center gap-1', className)} aria-hidden="true" data-color-dots={colors.length}>
      {colors.slice(0, limit).map((color) => (
        <span
          key={color}
          className="size-3 shrink-0 rounded-full border border-foreground/16"
          style={{ background: color }}
        />
      ))}
    </span>
  )
}
