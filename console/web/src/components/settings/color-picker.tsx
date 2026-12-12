import { cn } from '@dfs/ui/lib/utils'
import { type KeyboardEvent, type PointerEvent, type RefObject, useId, useRef, useState } from 'react'
import type { HsvColor } from '@/lib/color'
import { colorPickerCopy } from '../../copy/components/settings/color-picker'
import { useCopy } from '../../lib/language'

function clamp(value: number) {
  return Math.min(1, Math.max(0, value))
}

function useColorDrag(
  update: (event: PointerEvent<HTMLElement>) => void,
  onInteractionEnd?: () => void,
  focusTarget?: RefObject<HTMLElement | null>,
) {
  const [dragging, setDragging] = useState(false)
  const pointerId = useRef<number | null>(null)
  const stop = (event: PointerEvent<HTMLElement>) => {
    if (pointerId.current !== event.pointerId) return
    pointerId.current = null
    setDragging(false)
    onInteractionEnd?.()
  }
  return {
    thumbTransition: dragging ? undefined : 'left 80ms linear, top 80ms linear, background-color 80ms linear',
    handlers: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (pointerId.current !== null || event.button !== 0) return
        pointerId.current = event.pointerId
        const target = focusTarget?.current ?? event.currentTarget
        target.focus({ preventScroll: true })
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragging(true)
        update(event)
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        if (pointerId.current === event.pointerId) update(event)
      },
      onPointerUp: stop,
      onPointerCancel: stop,
      onLostPointerCapture: stop,
    },
  }
}

type ColorControlProps<T> = {
  label: string
  value: T
  onChange: (value: T) => void
  onInteractionEnd?: () => void
  className?: string
}

export function ColorSaturationValuePlane({
  label,
  value,
  onChange,
  onInteractionEnd,
  className,
}: ColorControlProps<HsvColor>) {
  const copy = useCopy(colorPickerCopy)

  const instructionsId = useId()
  const saturationRef = useRef<HTMLInputElement>(null)
  const { handlers, thumbTransition } = useColorDrag(
    (event) => {
      const bounds = event.currentTarget.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      onChange({
        ...value,
        s: clamp((event.clientX - bounds.left) / bounds.width),
        v: 1 - clamp((event.clientY - bounds.top) / bounds.height),
      })
    },
    onInteractionEnd,
    saturationRef,
  )

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>, axis: 's' | 'v') => {
    const step = event.shiftKey ? 0.1 : 0.02
    let next: number
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = clamp(value[axis] + step)
        break
      case 'ArrowLeft':
      case 'ArrowDown':
        next = clamp(value[axis] - step)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = 1
        break
      default:
        return
    }
    event.preventDefault()
    onChange({ ...value, [axis]: next })
  }

  const axes = [
    ['s', copy.saturationOf(label), copy.saturation(Math.round(value.s * 100))],
    ['v', copy.valueOf(label), copy.value(Math.round(value.v * 100))],
  ] as const

  return (
    <fieldset
      aria-label={copy.areaOf(label)}
      className={cn(
        'relative m-0 h-36 min-w-0 cursor-crosshair border-0 p-0 touch-none overflow-hidden bg-[linear-gradient(to_top,#000,transparent),linear-gradient(to_right,#fff,transparent)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-inset',
        className,
      )}
      style={{ backgroundColor: `hsl(${value.h} 100% 50%)` }}
      {...handlers}
    >
      <span id={instructionsId} className="sr-only">
        {copy.keysHint}
      </span>
      {axes.map(([axis, axisLabel, axisText]) => (
        <label key={axis} className="contents">
          <input
            ref={axis === 's' ? saturationRef : undefined}
            type="range"
            min={0}
            max={100}
            step="any"
            value={value[axis] * 100}
            aria-label={axisLabel}
            aria-describedby={instructionsId}
            aria-valuetext={`${Math.round(value[axis] * 100)}%`}
            className="peer sr-only"
            onKeyDown={(event) => onKeyDown(event, axis)}
            onChange={(event) => onChange({ ...value, [axis]: event.currentTarget.valueAsNumber / 100 })}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none invisible absolute bottom-2 left-2 z-10 rounded bg-popover px-1.5 py-0.5 text-popover-foreground text-xs peer-focus-visible:visible"
          >
            {axisText}
          </span>
        </label>
      ))}
      <span
        className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
        style={{
          left: `calc(${value.s} * (100% - 0.75rem) + 0.375rem)`,
          top: `calc(${1 - value.v} * (100% - 0.75rem) + 0.375rem)`,
          transition: thumbTransition,
        }}
      />
    </fieldset>
  )
}

export function ColorHueSlider({ label, value, onChange, onInteractionEnd, className }: ColorControlProps<number>) {
  const { handlers, thumbTransition } = useColorDrag((event) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width) return
    onChange(clamp((event.clientX - bounds.left) / bounds.width) * 360)
  }, onInteractionEnd)

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      onChange(event.key === 'Home' ? 0 : 360)
      return
    }
    if (!['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    const step = event.shiftKey ? 10 : 1
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1
    onChange((value + direction * step + 360) % 360)
  }

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(value)}
      className={cn(
        'relative flex h-6 cursor-pointer touch-none items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover',
        className,
      )}
      onKeyDown={onKeyDown}
      {...handlers}
    >
      <span
        aria-hidden="true"
        className="h-2.5 w-full rounded-full bg-[linear-gradient(to_right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)] shadow-[inset_0_0_0_1px_rgb(0_0_0/12%)]"
      />
      <span
        className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
        style={{
          left: `calc(${value / 360} * (100% - 1rem) + 0.5rem)`,
          backgroundColor: `hsl(${value} 100% 50%)`,
          transition: thumbTransition,
        }}
      />
    </div>
  )
}
