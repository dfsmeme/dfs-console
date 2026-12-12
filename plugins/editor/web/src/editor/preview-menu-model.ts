import { copyOf } from '@dfs/contracts'
import type { MenuOpenedBy } from '@dfs/ui/lib/context-menu'
import { previewMenuCopy } from '../copy/editor/preview-menu-model'

export type PreviewMenuAction = 'pick' | 'moment' | 'toggle' | 'copy-time'

export interface PreviewMenuEntry {
  action: PreviewMenuAction
  label: string
  disabled: string | null
}

export const MOMENT_UNAVAILABLE = (): string => copyOf(previewMenuCopy).cantNote
export const PICK_NEEDS_POINT = (): string => copyOf(previewMenuCopy).needPoint

export function previewMenuModel(facts: {
  playing: boolean
  pickBlocker: string | null
  momentBlocker: string | null
  openedBy: MenuOpenedBy
}): PreviewMenuEntry[] {
  const pickBlocker = facts.pickBlocker ?? (facts.openedBy === 'keyboard' ? PICK_NEEDS_POINT() : null)
  return [
    { action: 'pick', label: copyOf(previewMenuCopy).pickHere, disabled: pickBlocker },
    { action: 'moment', label: copyOf(previewMenuCopy).addNote, disabled: facts.momentBlocker },
    {
      action: 'toggle',
      label: facts.playing ? copyOf(previewMenuCopy).pause : copyOf(previewMenuCopy).play,
      disabled: null,
    },
    { action: 'copy-time', label: copyOf(previewMenuCopy).copyTime, disabled: null },
  ]
}

function pad(value: number, width = 2) {
  return String(value).padStart(width, '0')
}

export function frameClock(frame: number, fps: number) {
  const safe = Math.max(0, Math.floor(frame))
  const rate = fps > 0 ? fps : 30
  const totalSeconds = Math.floor(safe / rate + 1e-9)
  const frames = Math.max(0, Math.floor(safe - totalSeconds * rate + 1e-9))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const framePart = pad(frames, String(Math.max(1, Math.ceil(rate) - 1)).length)
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}.${framePart}` : `${minutes}:${pad(seconds)}.${framePart}`
}

export function frameTimeText(frame: number, fps: number) {
  return copyOf(previewMenuCopy).timeFrame(frameClock(frame, fps), Math.max(0, Math.floor(frame)))
}
