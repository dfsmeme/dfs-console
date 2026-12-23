import { type EditBox, type EditCanvas, type EditLayer, layerBox, layerEnd } from '@dfs/contracts'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { type PointerEvent, useRef, useSyncExternalStore } from 'react'
import type { FrameStore } from '@/editor/frame-store'
import { layersCopy } from '../copy/edit/layers'
import { type Corner, movedBox, resizedBox } from './boxes'
import { DRAG } from './edit-store'
import type { Edit } from './use-edit'

const CORNERS: readonly { corner: Corner; className: string }[] = [
  { corner: 'nw', className: '-top-1.5 -left-1.5 cursor-nwse-resize' },
  { corner: 'ne', className: '-top-1.5 -right-1.5 cursor-nesw-resize' },
  { corner: 'sw', className: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
  { corner: 'se', className: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
]

export function LayerBox({
  edit,
  layer,
  canvas,
  scale,
  fps,
  store,
}: {
  edit: Edit
  layer: Exclude<EditLayer, { kind: 'audio' }>
  canvas: EditCanvas
  scale: number
  fps: number
  store: FrameStore
}) {
  const copy = useCopy(layersCopy)
  const shown = useSyncExternalStore(store.subscribe, () => {
    const at = store.get() / fps
    return !layer.hidden && at >= layer.start - 1e-3 && at < layerEnd(layer) - 1e-3
  })
  const drag = useRef<{ box: EditBox; x: number; y: number; corner: Corner | null; key: string } | null>(null)
  if (!shown || scale <= 0) return null
  const box = layerBox(layer, canvas)
  const grab = (event: PointerEvent<HTMLElement>, corner: Corner | null) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { box, x: event.clientX, y: event.clientY, corner, key: `${DRAG}:box:${event.timeStamp}` }
  }
  const move = (event: PointerEvent<HTMLElement>) => {
    const now = drag.current
    if (!now) return
    const dx = (event.clientX - now.x) / scale
    const dy = (event.clientY - now.y) / scale
    if (Math.hypot(dx, dy) * scale < 2) return
    const keep = (layer.kind === 'video' || layer.kind === 'image') !== event.shiftKey
    const next = now.corner
      ? resizedBox(now.box, now.corner, dx, dy, keep)
      : movedBox(now.box, dx, dy, canvas, event.altKey ? 0 : 6 / scale)
    edit.update({ ...layer, box: next }, now.key)
  }
  const drop = () => {
    drag.current = null
  }
  const handlers = { onPointerMove: move, onPointerUp: drop, onPointerCancel: drop }
  return (
    <div
      className="absolute z-[3] cursor-move touch-none border-2 border-selection"
      style={{
        left: box.x * scale,
        top: box.y * scale,
        width: box.width * scale,
        height: box.height * scale,
      }}
      title={copy.moveBox}
      onPointerDown={(event) => grab(event, null)}
      {...handlers}
      data-testid="layer-box"
    >
      {CORNERS.map(({ corner, className }) => (
        <div
          key={corner}
          className={cn(
            'absolute size-3 touch-none rounded-full border-2 border-selection bg-white pointer-coarse:size-5',
            className,
          )}
          title={copy.resizeBox}
          onPointerDown={(event) => grab(event, corner)}
          {...handlers}
          data-testid={`layer-box-${corner}`}
        />
      ))}
    </div>
  )
}
