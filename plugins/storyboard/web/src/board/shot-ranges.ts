import {
  copyOf,
  listSeparator,
  SHOTLIST_PICK_PARAM,
  SHOTLIST_PLUGIN_ID,
  SHOTLIST_SHOT_PARAM,
  VIEW_LOCATE_PARAM,
} from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { itemCode } from '@dfs/ui/lib/board-time'
import { embedded, onHostShown, openViewInHost } from '@dfs/ui/lib/host'
import { useEffect, useState } from 'react'
import { fetchShots } from '@/lib/api'
import type { ShotRange } from '../../../shared/api'
import { shotRangesCopy } from '../copy/board/shot-ranges'

const POLL_MS = 15_000

export interface PanelShots {
  ids: string[]
  numbers: number[]
}

type Placed = Pick<ShotRange, 'id' | 'number' | 'panels'>

export function panelShots(shots: readonly Placed[], panel: string | ReadonlySet<string>): PanelShots {
  const ids = typeof panel === 'string' ? new Set([panel]) : panel
  const mine = shots.filter((shot) => shot.panels.some((id) => ids.has(id)))
  return {
    ids: mine.map((shot) => shot.id),
    numbers: mine.map((shot) => shot.number),
  }
}

export function shotsLabel(shots: PanelShots) {
  const copy = copyOf(shotRangesCopy)
  if (shots.ids.length === 0) return copy.none
  const ranges: { first: number; last: number }[] = []
  for (const n of shots.numbers) {
    const prior = ranges.at(-1)
    if (prior && prior.last + 1 === n) prior.last = n
    else ranges.push({ first: n, last: n })
  }
  return ranges
    .map(({ first, last }) =>
      first === last
        ? copy.one(itemCode('S', first - 1))
        : copy.range(itemCode('S', first - 1), itemCode('S', last - 1)),
    )
    .join(listSeparator())
}

const OPEN_PARAMS = {
  open: {},
  locate: { [VIEW_LOCATE_PARAM]: '1' },
  pick: { [SHOTLIST_PICK_PARAM]: '1' },
}

export function openShots(ids: readonly string[], how: keyof typeof OPEN_PARAMS = 'open') {
  if (!embedded) {
    toastManager.add({ type: 'error', title: copyOf(shotRangesCopy).needConsole })
    return
  }
  openViewInHost({
    plugin: SHOTLIST_PLUGIN_ID,
    params: { [SHOTLIST_SHOT_PARAM]: ids.join(','), ...OPEN_PARAMS[how] },
  }).catch((error: Error) =>
    toastManager.add({ type: 'error', title: copyOf(shotRangesCopy).openFailed, description: error.message }),
  )
}

export function useShotRanges(revision: number): readonly ShotRange[] | null {
  const [shots, setShots] = useState<readonly ShotRange[] | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const again = () => setTick((now) => now + 1)
    const timer = window.setInterval(again, POLL_MS)
    window.addEventListener('focus', again)
    const offShown = onHostShown(again)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', again)
      offShown()
    }
  }, [])
  useEffect(() => {
    if (tick < 0 || revision < 0) return
    const controller = new AbortController()
    fetchShots(controller.signal)
      .then((answer) => setShots(answer.ok ? answer.shots : null))
      .catch(() => {})
    return () => controller.abort()
  }, [revision, tick])
  return shots
}
