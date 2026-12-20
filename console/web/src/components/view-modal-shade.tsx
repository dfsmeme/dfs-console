import type { ModalDismissReason } from '@dfs/contracts'
import { type RefObject, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { type HoleRect, sameHole, shadeRects } from '@/lib/view-modal'

function holeOf(frame: HTMLIFrameElement | null): HoleRect | null {
  if (!frame?.isConnected || getComputedStyle(frame).visibility === 'hidden') return null
  const rect = frame.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

function useHole(frameRef: RefObject<HTMLIFrameElement | null>) {
  const [hole, setHole] = useState<HoleRect | null>(() => holeOf(frameRef.current))
  useEffect(() => {
    let frame = 0
    const track = () => {
      const next = holeOf(frameRef.current)
      setHole((current) => (sameHole(current, next) ? current : next))
      frame = requestAnimationFrame(track)
    }
    track()
    return () => cancelAnimationFrame(frame)
  }, [frameRef])
  return hole
}

export function ViewModalShade({
  frameRef,
  onDismiss,
}: {
  frameRef: RefObject<HTMLIFrameElement | null>
  onDismiss: (reason: ModalDismissReason) => void
}) {
  const hole = useHole(frameRef)
  const shown = hole !== null

  useEffect(() => {
    if (!shown) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onDismiss('escape')
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [shown, onDismiss])

  if (!hole) return null
  return createPortal(
    <div data-view-modal-shade>
      {shadeRects(hole).map(({ side, ...rect }) => (
        <div
          key={side}
          aria-hidden="true"
          data-view-modal-shade-side={side}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onDismiss('outside')}
          className="fade-in-0 fixed z-50 animate-in bg-black/32 backdrop-blur-sm duration-200 motion-reduce:animate-none"
          style={rect}
        />
      ))}
    </div>,
    document.body,
  )
}
