import { type PickedRef, RefPicker } from '@dfs/ui/components/ref-picker'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { ImageIcon, TypeIcon } from 'lucide-react'
import { type CSSProperties, type PointerEvent, useEffect, useRef, useState } from 'react'
import { stageCopy } from '../copy/board/stage'
import type { PickedSpot } from './comments'
import { type FrameHandle, FrameView } from './frame-view'
import { type Hit, hitAt, type TextUnit } from './hit'

interface Editing {
  unit: TextUnit
  element: HTMLElement | SVGElement
  text: string
  style: CSSProperties
}

type Box = NonNullable<PickedSpot['box']>

function boxStyle(box: Box, scale: number): CSSProperties {
  return { left: box.x * scale, top: box.y * scale, width: box.width * scale, height: box.height * scale }
}

const MIN_EDIT_WIDTH = 96
const VISIBLE_ALPHA = /^rgba\(\d+, \d+, \d+, 0(?:\.0+)?\)$/

function editStyle(element: Element, scale: number, stage: number): CSSProperties {
  const style = (element.ownerDocument.defaultView as Window).getComputedStyle(element)
  const box = element.getBoundingClientRect()
  const size = Number.parseFloat(style.fontSize) * scale
  const width = Math.min(Math.max(box.width * scale + 12, MIN_EDIT_WIDTH), stage)
  const left = Math.max(0, Math.min(box.x * scale - 6, stage - width))
  const lineHeight = Number.parseFloat(style.lineHeight)
  return {
    left,
    top: Math.max(0, box.y * scale - 4),
    width,
    minHeight: box.height * scale + 8,
    fontSize: Math.max(12, size),
    lineHeight: Number.isNaN(lineHeight) ? undefined : `${Math.max(14, lineHeight * scale)}px`,
    fontWeight: style.fontWeight,
    fontFamily: style.fontFamily,
    textAlign: style.textAlign as CSSProperties['textAlign'],
    color: VISIBLE_ALPHA.test(style.color) ? '#fff' : style.color,
  }
}

export function Stage({
  shot,
  frame,
  width,
  height,
  disabled,
  spot,
  onSpot,
  onText,
  onImage,
  onCaption,
}: {
  shot: string
  frame: string
  width: number
  height: number
  disabled: boolean
  spot: PickedSpot | null
  onSpot: (spot: PickedSpot | null) => void
  onText: (unit: TextUnit, text: string) => Promise<boolean>
  onImage: (node: number, picked: PickedRef, at: number | null) => void
  onCaption: () => void
}) {
  const copy = useCopy(stageCopy)

  const view = useRef<FrameHandle>(null)
  const overlay = useRef<HTMLButtonElement>(null)
  const [hover, setHover] = useState<Box | null>(null)
  const [hit, setHit] = useState<Hit | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const scale = view.current?.scale() ?? 0

  useEffect(() => {
    if (spot === null) setHit(null)
  }, [spot])

  const locate = (event: { clientX: number; clientY: number }) => {
    const box = overlay.current?.getBoundingClientRect()
    const document = view.current?.document()
    const ratio = view.current?.scale() ?? 0
    if (!box || !document || !ratio) return null
    return hitAt(document, (event.clientX - box.left) / ratio, (event.clientY - box.top) / ratio)
  }

  const pick = (found: Hit | null) => {
    setHit(found)
    onSpot(found?.spot ?? null)
  }

  const edit = (found: Hit | null) => {
    if (disabled || !found) return
    if (found.caption) {
      onCaption()
      return
    }
    if (!found.unit || !found.textElement || !view.current || !overlay.current) return
    const element = found.textElement as HTMLElement
    setEditing({
      unit: found.unit,
      element,
      text: found.unit.text,
      style: editStyle(element, view.current.scale(), overlay.current.clientWidth),
    })
    element.style.visibility = 'hidden'
  }

  const stop = async (save: boolean) => {
    if (!editing) return
    const { unit, element, text } = editing
    setEditing(null)
    const changed = save && text.trim() !== unit.text
    if (changed) onSpot(null)
    const saved = changed ? await onText(unit, text.trim()) : false
    if (!saved) element.style.visibility = ''
  }

  const move = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && !editing) setHover(locate(event)?.spot.box ?? null)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <FrameView
        shot={shot}
        frame={frame}
        width={width}
        height={height}
        lazy={false}
        handle={view}
        onShown={() => setHit(null)}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={copy.pickElement}
          ref={overlay}
          className="absolute inset-0 cursor-crosshair touch-manipulation select-none"
          onPointerMove={move}
          onPointerLeave={() => setHover(null)}
          onClick={(event) => {
            if (!editing) pick(locate(event))
          }}
          onDoubleClick={(event) => {
            if (!editing) edit(locate(event))
          }}
          data-testid="stage"
        />
        {hover && !editing ? (
          <div
            className="pointer-events-none absolute rounded-xs outline-2 outline-info/60"
            style={boxStyle(hover, scale)}
          />
        ) : null}
        {spot?.box && !editing ? (
          <div
            className="pointer-events-none absolute rounded-xs outline-2 outline-info outline-offset-1"
            style={boxStyle(spot.box, scale)}
            data-testid="picked"
          />
        ) : null}
        {editing ? (
          <textarea
            className="field-sizing-content absolute z-10 resize-none overflow-hidden rounded-xs bg-black/40 px-1.5 py-1 outline-2 outline-info outline-dashed"
            style={editing.style}
            value={editing.text}
            ref={(element) => {
              if (element && document.activeElement !== element) element.focus()
            }}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setEditing({ ...editing, text: event.target.value })}
            onBlur={() => void stop(true)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape') {
                event.stopPropagation()
                void stop(false)
              } else if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
            aria-label={copy.editText}
            data-testid="stage-text"
          />
        ) : null}
      </FrameView>
      {hit && spot && !disabled && (hit.unit || hit.image || hit.caption) ? (
        <div className="flex gap-1.5">
          {hit.unit || hit.caption ? (
            <Button variant="outline" size="xs" onClick={() => edit(hit)} data-testid="edit-text">
              <TypeIcon />
              {hit.caption ? copy.editVoice : copy.editText}
            </Button>
          ) : null}
          {hit.image ? (
            <RefPicker
              still
              trigger={
                <Button variant="outline" size="xs" data-testid="replace-image">
                  <ImageIcon />
                  {copy.changeImage}
                </Button>
              }
              onPick={(picked, at) => {
                if (hit.image) onImage(hit.image.node, picked, at)
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
