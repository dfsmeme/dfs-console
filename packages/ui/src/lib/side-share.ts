import { useCallback, useState } from 'react'
import { pluginId } from './plugin-page'
import { readStored, writeStored } from './stored'

function storageKey() {
  return `dfs-${pluginId()}-side-share`
}

export const DEFAULT_SHARE = 0.5
export const SIDE_MIN_REM = 20
export const LIST_MIN_REM = 17.5

export function sideWidth(share: number) {
  return `clamp(${SIDE_MIN_REM}rem, ${share * 100}%, calc(100% - ${LIST_MIN_REM}rem))`
}

export function shareOf(stored: string | null) {
  const share = Number(stored)
  return stored !== null && Number.isFinite(share) && share > 0 && share < 1 ? share : DEFAULT_SHARE
}

export function clampShare(side: number, total: number, rem: number) {
  const least = SIDE_MIN_REM * rem
  const most = total - LIST_MIN_REM * rem
  const width = Math.max(least, Math.min(most, side))
  return total > 0 ? width / total : DEFAULT_SHARE
}

export function useSideShare() {
  const [share, setShare] = useState(() => shareOf(readStored(storageKey())))
  const keep = useCallback((next: number) => {
    writeStored(storageKey(), String(next))
    setShare(next)
  }, [])
  return { share, setShare, keep }
}
