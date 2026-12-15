import type { LinkItem } from '@dfs/ui/components/link-tray'
import { itemCode, timeRange } from '@dfs/ui/lib/board-time'
import { itemTitle, overlapOf } from '@dfs/ui/lib/shot-span'
import { useEffect, useState } from 'react'
import { shotThumbUrl } from '@/lib/api'
import type { PanelView, ShotRange } from '../../../shared/api'
import { ESTIMATED } from './groups'

const RETRY_MS = 3000
const RETRIES = 20

function ShotThumb({ id, thumb }: { id: string; thumb: string }) {
  const [tries, setTries] = useState(0)
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading')
  useEffect(() => {
    if (state !== 'failed' || tries >= RETRIES) return
    const timer = setTimeout(() => {
      setTries(tries + 1)
      setState('loading')
    }, RETRY_MS)
    return () => clearTimeout(timer)
  }, [state, tries])
  return (
    <span className="flex h-16 min-w-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
      {state === 'failed' ? null : (
        <img
          key={tries}
          src={shotThumbUrl(id, thumb, tries)}
          alt=""
          className="h-full w-auto"
          onLoad={() => setState('shown')}
          onError={() => setState('failed')}
          data-testid="shot-thumb"
        />
      )}
    </span>
  )
}

export function shotLinks(
  shots: readonly ShotRange[],
  panels: readonly Pick<PanelView, 'id' | 'name'>[],
  ids: ReadonlySet<string>,
): LinkItem[] {
  return shots.flatMap((shot) => {
    if (!shot.panels.some((id) => ids.has(id))) return []
    const overlap = shot.time && overlapOf(shot.time.spans, ids)
    const mark = shot.time?.estimated ? ESTIMATED : ''
    const name = panels.find((panel) => shot.panels.includes(panel.id))?.name ?? ''
    return [
      {
        id: shot.id,
        code: itemCode('S', shot.number - 1),
        title: itemTitle(shot.voice, name),
        range: overlap ? timeRange(overlap.start, overlap.end, mark) : '',
        seconds: overlap?.seconds ?? null,
        mark,
        thumb: shot.thumb ? <ShotThumb key={shot.thumb} id={shot.id} thumb={shot.thumb} /> : null,
      },
    ]
  })
}
