import { copyOf } from '@dfs/contracts'
import { NOT_EMBEDDED_JUMP, NOT_EMBEDDED_VIEWER } from '@/viewer/viewer'
import { clipMenuCopy } from '../copy/timeline/clip-menu-model'
import { canLoop, MIN_LOOP_FRAMES } from './loop'
import { isSelectable } from './references'
import type { TimelineItem } from './tracks'

export type ClipMenuAction = 'view' | 'play' | 'loop' | 'assistant' | 'library' | 'copy' | 'original'

export interface ClipMenuEntry {
  action: ClipMenuAction
  label: string
  disabled: string | null
}

export type ClipMenuGroup = ClipMenuEntry[]

export interface ClipMenuFacts {
  item: TimelineItem
  path: string | null
  embedded: boolean
  looping: boolean
  asset: boolean
}

export const UNKNOWN_FILE = (): string => copyOf(clipMenuCopy).unknownFile

export { isMenuKey, LONG_PRESS_MS, LONG_PRESS_SLOP, MENU_EDGE, movedBeyond } from '@dfs/ui/lib/context-menu'
export {
  type Box,
  boxAround,
  HINT_MIN_ROOM,
  type HintPlace,
  type HintSide,
  hintPlacement,
} from '@/lib/context-menu'

export function hasClipMenu(item: TimelineItem) {
  return isSelectable(item)
}

export function clipMenuModel(facts: ClipMenuFacts): ClipMenuGroup[] {
  const { item, path, embedded } = facts
  const image = item.kind === 'image'
  const groups: ClipMenuGroup[] = []
  const range = { key: item.key, from: item.from, to: item.to, label: item.label }
  const top: ClipMenuEntry[] = []
  const unknown = path ? null : UNKNOWN_FILE()
  top.push({
    action: 'view',
    label: copyOf(clipMenuCopy).viewInPanel,
    disabled: unknown ?? (embedded ? null : NOT_EMBEDDED_VIEWER()),
  })
  top.push({ action: 'play', label: copyOf(clipMenuCopy).playFrom, disabled: null })
  top.push({
    action: 'loop',
    label: facts.looping ? copyOf(clipMenuCopy).stopLoop : copyOf(clipMenuCopy).loop,
    disabled: facts.looping || canLoop(range) ? null : copyOf(clipMenuCopy).tooShort(MIN_LOOP_FRAMES),
  })
  groups.push(top)
  if (!image) groups.push([{ action: 'assistant', label: copyOf(clipMenuCopy).hand, disabled: unknown }])
  const find: ClipMenuEntry[] = []
  if (facts.asset)
    find.push({
      action: 'library',
      label: copyOf(clipMenuCopy).openInAssets,
      disabled: embedded ? null : NOT_EMBEDDED_JUMP(),
    })
  if (find.length) groups.push(find)
  groups.push([
    { action: 'copy', label: copyOf(clipMenuCopy).copyPath, disabled: unknown },
    { action: 'original', label: copyOf(clipMenuCopy).openOriginal, disabled: unknown },
  ])
  return groups
}

type ListenTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

export function closeWhenLeaving(view: ListenTarget, close: () => void) {
  view.addEventListener('blur', close)
  return () => view.removeEventListener('blur', close)
}
