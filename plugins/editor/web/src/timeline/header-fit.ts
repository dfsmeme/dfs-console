import { copyOf } from '@dfs/contracts'
import { headerFitCopy } from '../copy/timeline/header-fit'
export type ToolsLevel = 'labels' | 'icons' | 'menu' | 'all'

export interface ToolsWidths {
  labels: number
  icons: number
  menu: number
}

export interface HeaderGeometry {
  innerRight: number
  gap: number
  zoomWidth: number
  keepRight: number
  reserve: number
}

const SUBPIXEL = 0.5

export function toolsSpace({ innerRight, gap, zoomWidth, keepRight, reserve }: HeaderGeometry) {
  return innerRight - zoomWidth - gap - (keepRight + reserve + gap)
}

export function toolsLevel(space: number, widths: ToolsWidths): ToolsLevel {
  if (widths.labels <= space + SUBPIXEL) return 'labels'
  if (widths.icons <= space + SUBPIXEL) return 'icons'
  if (widths.menu <= space + SUBPIXEL) return 'menu'
  return 'all'
}

export type FitTexts = readonly [full: string, short: string]

export function scanStatsTexts(tracks: number, items: number): FitTexts {
  return [copyOf(headerFitCopy).summary(tracks, items), copyOf(headerFitCopy).summaryShort(tracks, items)]
}

export function scanProgressTexts(progress: number): FitTexts {
  const percent = `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`
  return [copyOf(headerFitCopy).scanning(percent), percent]
}

export function widestFitting(widths: readonly number[], space: number) {
  const index = widths.findIndex((width) => width > 0 && width <= space + SUBPIXEL)
  return index < 0 ? null : index
}

export interface FitWatchEnv {
  ResizeObserver: new (callback: () => void) => Pick<ResizeObserver, 'observe' | 'disconnect'>
  fonts: Pick<FontFaceSet, 'ready' | 'addEventListener' | 'removeEventListener'> | null
}

export function watchFit(targets: readonly Element[], decide: () => void, env: FitWatchEnv) {
  let live = true
  const again = () => {
    if (live) decide()
  }
  decide()
  const observer = new env.ResizeObserver(again)
  for (const target of targets) observer.observe(target)
  void env.fonts?.ready.then(again)
  env.fonts?.addEventListener('loadingdone', again)
  return () => {
    live = false
    observer.disconnect()
    env.fonts?.removeEventListener('loadingdone', again)
  }
}
