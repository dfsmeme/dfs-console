import { type RefKind, startRefDrag, VIEW_DRAG_ENDED } from '@dfs/contracts'
import type { DragEvent } from 'react'
import { useMediaQuery } from './media-query'
import { pluginId } from './plugin-page'

const COARSE_POINTER = '(pointer: coarse)'
export const REF_DRAG_ATTR = 'data-ref-drag'

let pending: { token: string; drop: () => void } | null = null

export function refDropped(token: string) {
  if (pending?.token !== token) return
  const { drop } = pending
  pending = null
  drop()
}

export interface RefTarget {
  kind: RefKind
  id: string
  label: string
}

export interface RefDragProps {
  draggable: true
  [REF_DRAG_ATTR]: ''
  onDragStart: (event: DragEvent<HTMLElement>) => void
  onDragEnd: () => void
}

export function refDragProps(target: RefTarget, drop: () => void): RefDragProps {
  let token: string | null = null
  return {
    draggable: true,
    [REF_DRAG_ATTR]: '',
    onDragStart: (event) => {
      event.stopPropagation()
      const started = startRefDrag(event, { plugin: pluginId(), ...target })
      if (!started) return
      token = started.params.token
      pending = { token, drop }
      window.parent.postMessage(started, window.location.origin)
    },
    onDragEnd: () => {
      if (token) window.parent.postMessage({ method: VIEW_DRAG_ENDED, params: { token } }, window.location.origin)
    },
  }
}

export function useCanDragRefs(enabled: boolean) {
  const coarse = useMediaQuery(COARSE_POINTER)
  return enabled && !coarse && window.parent !== window
}
