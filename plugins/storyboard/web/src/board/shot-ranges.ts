import { copyOf, SHOTLIST_PLUGIN_ID, SHOTLIST_SHOT_PARAM } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { embedded, onHostShown, openViewInHost } from '@dfs/ui/lib/host'
import { useEffect, useState } from 'react'
import { fetchShots } from '@/lib/api'
import type { ShotRange } from '../../../shared/api'
import { shotRangesCopy } from '../copy/board/shot-ranges'

const POLL_MS = 15_000

export interface PanelShots {
  ids: string[]
  first: number
  last: number
}

export function panelShots(shots: readonly ShotRange[], panel: string): PanelShots {
  const mine = shots.filter((shot) => shot.panels.includes(panel))
  return {
    ids: mine.map((shot) => shot.id),
    first: mine[0]?.number ?? 0,
    last: mine.at(-1)?.number ?? 0,
  }
}

export function shotsLabel(shots: PanelShots) {
  const copy = copyOf(shotRangesCopy)
  if (shots.ids.length === 0) return copy.none
  return shots.first === shots.last ? copy.one(shots.first) : copy.range(shots.first, shots.last)
}

export function openShots(ids: readonly string[]) {
  if (!embedded) {
    toastManager.add({ type: 'error', title: copyOf(shotRangesCopy).needConsole })
    return
  }
  openViewInHost({ plugin: SHOTLIST_PLUGIN_ID, params: { [SHOTLIST_SHOT_PARAM]: ids.join(',') } }).catch(
    (error: Error) =>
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
