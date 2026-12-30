import { ASSET_KIND_LABELS, type AssetKind, copyOf } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { assetCardCopy } from '../copy/library/asset-card'

export const KIND_DOTS: Record<AssetKind, string> = {
  screen: 'bg-kind-screen',
  audio: 'bg-kind-audio',
  footage: 'bg-kind-footage',
  image: 'bg-kind-image',
  render: 'bg-kind-render',
  other: 'bg-kind-other',
}

export function KindDot({ kind, className }: { kind: AssetKind; className?: string }) {
  return <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', KIND_DOTS[kind], className)} />
}

export function CompactKind({ kind, className }: { kind: AssetKind; className?: string }) {
  const label = useCopy(ASSET_KIND_LABELS)[kind]
  const copy = useCopy(assetCardCopy)
  return (
    <span className={cn('min-w-0 truncate', className)} title={label}>
      {kind === 'screen' ? copy.shortScreen : label}
    </span>
  )
}

export function KindBadge({ kind, className }: { kind: AssetKind; className?: string }) {
  return (
    <Badge variant="outline" className={cn('min-w-0 shrink gap-1.5 font-normal', className)} data-kind={kind}>
      <KindDot kind={kind} />
      <span className="truncate">{copyOf(ASSET_KIND_LABELS)[kind]}</span>
    </Badge>
  )
}
