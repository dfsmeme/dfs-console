import type { SHOWN_COVERS, StyleBrief } from '@dfs/contracts'
import { bothOf, type LocalizedText } from '@dfs/contracts'
import { Palette } from 'lucide-react'
import { useState } from 'react'
import { shownCoverUrl } from '@/lib/api'
import { shownCoverCopy } from '../copy/library/shown-cover'

export const SHOWN_COVER_NOTES: Record<(typeof SHOWN_COVERS)[number], LocalizedText | null> = {
  cover: null,
  example: bothOf(shownCoverCopy, 'example'),
  swatch: bothOf(shownCoverCopy, 'swatch'),
}

export function ShownCover({
  style,
  alt = '',
  iconClassName = 'size-6',
}: {
  style: Pick<StyleBrief, 'id' | 'version' | 'shownCover'>
  alt?: string
  iconClassName?: string
}) {
  const url = style.shownCover ? shownCoverUrl(style) : null
  const [failed, setFailed] = useState<string | null>(null)
  if (!url || failed === url)
    return <Palette className={`${iconClassName} text-muted-foreground/64`} aria-hidden="true" data-no-cover />
  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      draggable={false}
      className="size-full object-contain"
      data-shown-cover={style.shownCover}
      onError={() => setFailed(url)}
    />
  )
}
