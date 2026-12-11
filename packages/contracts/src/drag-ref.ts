import { z } from 'zod'

export const DRAG_REF_TYPE = 'application/x-dfs-ref+json'
export const VIEW_DRAG_STARTED = 'ui/notifications/drag-started'
export const VIEW_DRAG_ENDED = 'ui/notifications/drag-ended'
export const REF_DROPPED = 'ui/notifications/ref-dropped'
export const DRAG_REF_LABEL_LIMIT = 200

export const REF_KINDS = ['asset', 'panel', 'shot', 'style', 'effect'] as const

export const RefKind = z.enum(REF_KINDS)

export type RefKind = z.infer<typeof RefKind>

const DragToken = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)

export const DragRef = z.object({
  v: z.literal(1),
  plugin: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  kind: RefKind,
  id: z.string().min(1).max(200),
  label: z.string().trim().min(1).max(DRAG_REF_LABEL_LIMIT),
  token: DragToken,
})

export type DragRef = z.infer<typeof DragRef>

export function refHandoffId(kind: RefKind, id: string) {
  return `${kind}-${id}`
}

export function hasDragRef(types: ReadonlyArray<string> | undefined | null) {
  return Boolean(types && Array.from(types).includes(DRAG_REF_TYPE))
}

export function parseDragRef(text: string): DragRef | null {
  try {
    const parsed = DragRef.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function newDragToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const ViewDragStarted = z.object({
  method: z.literal(VIEW_DRAG_STARTED),
  params: DragRef,
})

export type ViewDragStarted = z.infer<typeof ViewDragStarted>

export const ViewDragEnded = z.object({
  method: z.literal(VIEW_DRAG_ENDED),
  params: z.object({ token: DragToken }),
})

export type ViewDragEnded = z.infer<typeof ViewDragEnded>

export const RefDropped = z.object({
  method: z.literal(REF_DROPPED),
  params: z.object({ token: DragToken, kind: RefKind, id: z.string().min(1).max(200) }),
})

export type RefDropped = z.infer<typeof RefDropped>

interface DragStart {
  readonly dataTransfer: { setData(format: string, data: string): void; effectAllowed: string } | null
}

export function startRefDrag(event: DragStart, ref: Omit<DragRef, 'v' | 'token'>): ViewDragStarted | null {
  if (!event.dataTransfer) return null
  const full: DragRef = { v: 1, ...ref, token: newDragToken() }
  event.dataTransfer.setData(DRAG_REF_TYPE, JSON.stringify(full))
  event.dataTransfer.effectAllowed = 'copy'
  return { method: VIEW_DRAG_STARTED, params: full }
}
