import {
  DRAG_REF_TYPE,
  type DragRef,
  parseDragRef,
  parseViewNotification,
  REF_DROPPED,
  type RefDropped,
  VIEW_DRAG_ENDED,
  VIEW_DRAG_STARTED,
} from '@dfs/contracts'
import { viewServes } from './view-bridge'

export interface RefDrag {
  ref: DragRef
  owner: string
  source: string
  post: (message: RefDropped) => void
}

let current: RefDrag | null = null

export type ViewRefDrag = { kind: 'started'; ref: DragRef } | { kind: 'ended'; token: string }

export function viewRefDrag(data: unknown): ViewRefDrag | null {
  const notification = parseViewNotification(data)
  if (notification?.method === VIEW_DRAG_STARTED) return { kind: 'started', ref: notification.params }
  if (notification?.method === VIEW_DRAG_ENDED) return { kind: 'ended', token: notification.params.token }
  return null
}

export function noteRefDrag(drag: RefDrag) {
  current = drag
}

export function endRefDrag(token: string) {
  if (current?.ref.token === token) current = null
}

export function forgetRefDrags(owner: string, source: string) {
  if (current?.owner === owner && current.source === source) current = null
}

export function activeRefDrag() {
  return current
}

export type RefDropResult = 'dropped' | 'lost'

export function dropRef(transfer: Pick<DataTransfer, 'getData'>, conversation: string): RefDropResult {
  const ref = parseDragRef(transfer.getData(DRAG_REF_TYPE))
  const drag = current
  if (!ref || !drag || drag.ref.token !== ref.token || !viewServes(drag.owner, conversation)) return 'lost'
  current = null
  drag.post({ method: REF_DROPPED, params: { token: ref.token, kind: ref.kind, id: ref.id } })
  return 'dropped'
}
