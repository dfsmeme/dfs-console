import { type KeyboardEvent, type PointerEvent, type RefObject, useEffect, useRef, useState } from 'react'
import { splitterCopy } from '../copy/components/splitter'
import { useCopy } from '../lib/language'
import { pluginNames } from '../lib/plugin-page'
import { clampShare } from '../lib/side-share'

const KEY_STEP = 24

function useNoTextSelection(active: boolean) {
  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    const previous = root.style.userSelect
    root.style.userSelect = 'none'
    window.getSelection()?.removeAllRanges()
    return () => {
      root.style.userSelect = previous
    }
  }, [active])
}

function remPixels() {
  return Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
}

export function SideSplitter({
  row,
  onResize,
  onResizeEnd,
}: {
  row: RefObject<HTMLElement | null>
  onResize: (share: number) => void
  onResizeEnd: (share: number) => void
}) {
  const copy = useCopy(splitterCopy)

  const dragging = useRef(false)
  const latest = useRef<number | null>(null)
  const [active, setActive] = useState(false)
  useNoTextSelection(active)

  const shareAt = (sideWidth: number) => {
    const box = row.current?.getBoundingClientRect()
    return clampShare(sideWidth, box?.width ?? 0, remPixels())
  }

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    window.getSelection()?.removeAllRanges()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragging.current = true
    latest.current = null
    setActive(true)
  }
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const box = row.current?.getBoundingClientRect()
    if (!dragging.current || !box) return
    const share = shareAt(box.right - event.clientX)
    latest.current = share
    onResize(share)
  }
  const finish = () => {
    if (!dragging.current) return
    dragging.current = false
    setActive(false)
    if (latest.current !== null) onResizeEnd(latest.current)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const delta = event.key === 'ArrowLeft' ? KEY_STEP : event.key === 'ArrowRight' ? -KEY_STEP : 0
    const box = row.current?.getBoundingClientRect()
    const edge = event.currentTarget.parentElement?.getBoundingClientRect().left
    if (!delta || !box || edge === undefined) return
    event.preventDefault()
    onResizeEnd(shareAt(box.right - edge + delta))
  }

  return (
    <div className="relative hidden w-0 shrink-0 @min-[40rem]:block">
      <button
        type="button"
        aria-label={copy.width(pluginNames().noun)}
        data-dragging={active}
        data-testid="side-splitter"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onKeyDown={onKeyDown}
        className="-start-[2px] absolute inset-y-0 z-30 w-[5px] cursor-col-resize touch-none outline-none transition-colors hover:bg-ring/60 focus-visible:bg-ring data-[dragging=true]:bg-ring"
      />
      {active ? <div aria-hidden="true" className="fixed inset-0 z-40 cursor-col-resize select-none" /> : null}
    </div>
  )
}
