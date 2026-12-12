import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Kbd } from '@dfs/ui/components/ui/kbd'
import type { Point } from '@dfs/ui/lib/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { SquareMousePointer } from 'lucide-react'
import {
  type PointerEvent,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { menuTarget, PageMenu, type PageMenuTrigger, usePageMenu } from '@/components/page-menu'
import type { FrameStore } from '@/editor/frame-store'
import { frameTimeText } from '@/editor/preview-menu-model'
import { stageNote } from '@/editor/staged-notes'
import { errorText } from '@/lib/failure'
import { composeInHost, embedded } from '@/lib/host'
import type { Moment } from '@/timeline/panels'
import type { PickMatch } from '@/timeline/pick-match'
import { pickOverlayCopy } from '../copy/pick/pick-overlay'
import type { Box } from './layers'
import { PICK_MENU, PickMenuContent } from './pick-menu'
import { PickPanel, type SendState, type StillState } from './pick-panel'
import type { Picker, PickHover } from './picker'
import {
  buildPick,
  coversHint,
  type FrameRect,
  floatingSpot,
  labelAbove,
  type PickTarget,
  POPOVER_WIDTH,
  pickHandoff,
  pickName,
  popoverPlacement,
  type SelectedLayer,
  shortLocation,
  shownName,
  toStage,
} from './selection'
import { boxedShot, STILL_MAX_EDGE, type Still } from './shot'

export const SENT_CLOSE_MS = 1500

interface Selection {
  frame: number
  layers: SelectedLayer[]
  index: number
  still: Promise<Still>
}

export interface PickOverlayProps {
  active: boolean
  stageRef: RefObject<HTMLDivElement | null>
  frameRef: RefObject<HTMLDivElement | null>
  picker: Picker
  store: FrameStore
  pickMatch?: PickMatch | null | undefined
  dock: HTMLElement | null
  onDockChange: (docked: boolean) => void
  onPause: () => void
  onPicked?: (target: PickTarget | null) => void
  moment?: (frame: number) => Moment | null
  onExit: () => void
  pickAt?: PickAt | null
  refreshKey?: unknown
}

export interface PickAt {
  point: Point
  nonce: number
}

function frameRectIn(stage: HTMLElement | null, frame: HTMLElement | null): FrameRect | null {
  if (!stage || !frame) return null
  const outer = stage.getBoundingClientRect()
  const inner = frame.getBoundingClientRect()
  return { left: inner.left - outer.left, top: inner.top - outer.top, width: inner.width, height: inner.height }
}

function coarsePointer() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
}

function inMenu(target: EventTarget | null) {
  return target instanceof Element && target.closest('[role="menu"]') !== null
}

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

function OutlineBox({
  box,
  label,
  tone,
  testId,
  labelRef,
}: {
  box: Box
  label: string | null
  tone: 'hover' | 'picked'
  testId: string
  labelRef?: Ref<HTMLSpanElement>
}) {
  return (
    <div
      className="pointer-events-none absolute"
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      data-testid={testId}
    >
      <div
        className={cn(
          'absolute -inset-px rounded-xs shadow-[0_0_0_1px_rgba(0,0,0,0.45)]',
          tone === 'hover' ? 'border border-selection border-dashed' : 'border-2 border-selection',
        )}
      />
      {label ? (
        <span
          ref={labelRef}
          className={cn(
            'absolute max-w-[min(320px,80vw)] truncate rounded-xs px-1.5 py-px font-mono text-[11px] text-selection-foreground leading-4',
            labelAbove(box) ? 'bottom-full left-[-2px] mb-0.5' : 'top-1 left-1',
            tone === 'hover' ? 'bg-selection/80' : 'bg-selection',
          )}
        >
          {label}
        </span>
      ) : null}
    </div>
  )
}

export function PickOverlay({
  active,
  stageRef,
  frameRef,
  picker,
  store,
  pickMatch,
  dock,
  onDockChange,
  onPause,
  onPicked,
  moment,
  onExit,
  pickAt = null,
  refreshKey,
}: PickOverlayProps) {
  const copy = useCopy(pickOverlayCopy)

  const composition = picker.composition
  const overlayRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const hintRef = useRef<HTMLParagraphElement>(null)
  const hoverLabelRef = useRef<HTMLSpanElement>(null)
  const [hintCovered, setHintCovered] = useState(false)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [hover, setHover] = useState<PickHover | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [still, setStill] = useState<StillState>({ kind: 'pending' })
  const [text, setText] = useState('')
  const [listOpen, setListOpen] = useState(false)
  const [send, setSend] = useState<SendState>({ kind: 'idle' })
  const [popoverSize, setPopoverSize] = useState({ width: POPOVER_WIDTH, height: 320 })
  const [docked, setDocked] = useState(false)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const hoverFrame = useRef(0)
  const hoverToken = useRef(0)
  const selectToken = useRef(0)

  const clear = useCallback(() => {
    setSelection(null)
    setSend({ kind: 'idle' })
    setDocked(false)
  }, [])

  useEffect(() => {
    if (active) {
      picker.warm()
      return
    }
    setHover(null)
    clear()
  }, [active, clear, picker])

  useEffect(() => {
    const element = stageRef.current
    if (!active || !element) return
    const update = () => {
      const rect = element.getBoundingClientRect()
      setStageSize((previous) =>
        previous.width === rect.width && previous.height === rect.height
          ? previous
          : { width: rect.width, height: rect.height },
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [active, stageRef])

  useEffect(() => {
    const layer = selection?.layers[selection.index]
    onPicked?.(selection && layer ? { frame: selection.frame, ...layer.target } : null)
  }, [selection, onPicked])

  useEffect(() => onPicked?.(null), [onPicked])

  const isDocked = docked && selection !== null
  useEffect(() => onDockChange(isDocked), [isDocked, onDockChange])
  useEffect(() => onDockChange(false), [onDockChange])

  const attachText = useCallback((element: HTMLTextAreaElement | null) => {
    if (element && !coarsePointer()) requestAnimationFrame(() => element.focus())
  }, [])

  useEffect(() => {
    if (!selection) return
    const frame = selection.frame
    return store.subscribe(() => {
      if (store.get() !== frame) clear()
    })
  }, [selection, store, clear])

  useEffect(() => {
    if (!selection) return
    let current = true
    setStill({ kind: 'pending' })
    void selection.still.then((result) => {
      if (current) setStill(result.ok ? { kind: 'ready' } : { kind: 'failed', error: result.error })
    })
    return () => {
      current = false
    }
  }, [selection?.still, selection])

  useEffect(() => cancelAnimationFrame(hoverFrame.current), [])

  const select = useCallback(
    async (x: number, y: number) => {
      const token = ++selectToken.current
      const layers = await picker.layers(x, y).catch(() => null)
      if (token !== selectToken.current) return false
      if (!layers?.length) {
        clear()
        return false
      }
      const frame = store.get()
      setSend({ kind: 'idle' })
      setDocked(false)
      setSelection({ frame, layers, index: 0, still: picker.still(frame) })
      return true
    },
    [picker, store, clear],
  )

  const refreshed = useRef(refreshKey)
  useEffect(() => {
    if (refreshed.current === refreshKey) return
    refreshed.current = refreshKey
    setHover(null)
    clear()
  }, [refreshKey, clear])

  useEffect(() => {
    const hot = import.meta.hot
    if (!hot) return
    const refresh = () => {
      setHover(null)
      clear()
    }
    hot.on('vite:afterUpdate', refresh)
    return () => hot.off('vite:afterUpdate', refresh)
  }, [clear])

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    pointer.current = { x: event.clientX, y: event.clientY }
    if (hoverFrame.current) return
    hoverFrame.current = requestAnimationFrame(() => {
      hoverFrame.current = 0
      const point = pointer.current
      if (!point) return
      const token = ++hoverToken.current
      void picker
        .hover(point.x, point.y)
        .catch(() => null)
        .then((found) => {
          if (token === hoverToken.current) setHover(found)
        })
    })
  }

  const onPointerLeave = () => {
    pointer.current = null
    hoverToken.current += 1
    setHover(null)
  }

  const onClick = (event: { clientX: number; clientY: number }) => {
    const { clientX, clientY } = event
    onPause()
    requestAnimationFrame(() => void select(clientX, clientY))
  }

  const pickNonce = pickAt?.nonce ?? null
  const pickAtRef = useRef(pickAt)
  pickAtRef.current = pickAt
  const pickedAt = useRef<number | null>(null)
  useEffect(() => {
    const request = pickAtRef.current
    if (!active || pickNonce === null || !request || pickedAt.current === request.nonce) return
    onPause()
    const frame = requestAnimationFrame(() => {
      pickedAt.current = request.nonce
      void select(request.point.x, request.point.y)
    })
    return () => cancelAnimationFrame(frame)
  }, [active, pickNonce, onPause, select])

  const moveLayer = useCallback((delta: 1 | -1) => {
    setSelection((current) => {
      if (!current) return current
      const index = Math.min(current.layers.length - 1, Math.max(0, current.index + delta))
      return index === current.index ? current : { ...current, index }
    })
    setSend((state) => (state.kind === 'failed' ? { kind: 'idle' } : state))
  }, [])

  const inPickedBox = (point: Point) => {
    const current = selectionRef.current
    const box = current?.layers[current.index]?.box
    const stage = stageRef.current
    const frameElement = frameRef.current
    if (!box || !stage || !frameElement) return false
    const frameRect = frameRectIn(stage, frameElement)
    if (!frameRect) return false
    const shown = toStage(box, frameRect, composition.width)
    const origin = stage.getBoundingClientRect()
    const x = point.x - origin.left
    const y = point.y - origin.top
    return x >= shown.x && x <= shown.x + shown.width && y >= shown.y && y <= shown.y + shown.height
  }
  const pickMenu = usePageMenu(PICK_MENU, {
    enabled: active,
    onTrigger: (trigger: PageMenuTrigger, show: () => void) => {
      const point = trigger.point
      if (!point) {
        if (selectionRef.current) show()
        return
      }
      if (inPickedBox(point)) {
        show()
        return
      }
      onPause()
      requestAnimationFrame(() => {
        void select(point.x, point.y).then((picked) => {
          if (picked) show()
        })
      })
    },
  })
  const closePickMenu = pickMenu.close
  useEffect(() => {
    if (!selection) closePickMenu()
  }, [selection, closePickMenu])

  useEffect(() => {
    if (!active) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onExit()
        return
      }
      if (!selection || isTyping(event.target) || inMenu(event.target)) return
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault()
        moveLayer(event.key === 'ArrowUp' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, selection, onExit, moveLayer])

  const layerIndex = selection?.index ?? null
  useEffect(() => {
    if (layerIndex === null) return
    const current = listRef.current?.querySelector(`[data-index="${layerIndex}"]`)
    current?.scrollIntoView({ block: 'nearest' })
  }, [layerIndex])

  const pickOf = (current: Selection, layer: SelectedLayer) =>
    buildPick(
      {
        id: composition.id,
        width: composition.width,
        height: composition.height,
        fps: composition.fps,
        durationInFrames: composition.durationInFrames,
      },
      current.frame,
      layer,
    )

  const shotOf = async (current: Selection, layer: SelectedLayer) => {
    const shot = await current.still
    return shot.ok ? await boxedShot(shot.image, layer.box, composition, STILL_MAX_EDGE).catch(() => null) : null
  }

  const exitLater = (done: Selection) => {
    setTimeout(() => {
      if (selectionRef.current === done) onExit()
    }, SENT_CLOSE_MS)
  }

  const submit = async () => {
    if (!selection) return
    const layer = selection.layers[selection.index]
    const request = text.trim()
    if (!layer || !request || send.kind === 'sending' || !embedded) return
    setSend({ kind: 'sending' })
    try {
      const image = await shotOf(selection, layer)
      await composeInHost(
        pickHandoff(layer, request, pickOf(selection, layer), image, moment?.(selection.frame) ?? null),
      )
      setSend({ kind: 'composed' })
      setText('')
      exitLater(selection)
    } catch (error) {
      setSend({ kind: 'failed', error: copyOf(pickOverlayCopy).fillFailed(errorText(error)) })
    }
  }

  const stage = () => {
    if (!selection) return
    const layer = selection.layers[selection.index]
    const request = text.trim()
    if (!layer || !request || send.kind === 'sending') return
    const at = moment?.(selection.frame) ?? null
    const image = selection.still.then((shot) =>
      shot.ok ? boxedShot(shot.image, null, composition, STILL_MAX_EDGE) : null,
    )
    stageNote(
      {
        composition: { id: composition.id, width: composition.width, height: composition.height, fps: composition.fps },
        frame: selection.frame,
        where: at?.where ?? null,
        short: at?.short ?? null,
        time: at?.time ?? frameTimeText(selection.frame, composition.fps),
        request,
        source: {
          kind: 'pick',
          name: pickName(layer),
          at: layer.at ? `${layer.at.file}:${layer.at.line}:${layer.at.column}` : null,
          box: layer.box,
        },
        image: null,
      },
      image,
    )
    setSend({ kind: 'staged' })
    setText('')
    exitLater(selection)
  }

  const onText = (value: string) => {
    setText(value)
    if (send.kind === 'failed') setSend({ kind: 'idle' })
  }

  const frame = active ? frameRectIn(stageRef.current, frameRef.current) : null
  const layer = selection?.layers[selection.index] ?? null
  const pickedBox = frame && layer?.box ? toStage(layer.box, frame, composition.width) : null
  const wanted =
    frame && selection
      ? popoverPlacement(stageSize, pickedBox ?? { x: frame.left, y: frame.top, width: 0, height: 0 }, popoverSize)
      : null
  const placement = wanted?.kind === 'panel' && !dock ? floatingSpot(stageSize, popoverSize) : wanted
  const needsPanel = placement?.kind === 'panel'

  useLayoutEffect(() => {
    const element = popoverRef.current
    if (element) {
      const rect = element.getBoundingClientRect()
      setPopoverSize((previous) =>
        previous.width === rect.width && previous.height === rect.height
          ? previous
          : { width: rect.width, height: rect.height },
      )
    }
    if (needsPanel && !docked) setDocked(true)
    const covered = coversHint(
      hoverLabelRef.current?.getBoundingClientRect() ?? null,
      hintRef.current?.getBoundingClientRect() ?? null,
    )
    if (covered !== hintCovered) setHintCovered(covered)
  })

  if (!active || !frame || frame.width <= 0 || stageSize.width <= 0) return null
  const hoverBox = hover ? toStage(hover.box, frame, composition.width) : null

  const panel =
    selection && layer ? (
      <PickPanel
        variant={isDocked ? 'panel' : 'popover'}
        layers={selection.layers}
        index={selection.index}
        frame={selection.frame}
        fps={composition.fps}
        match={pickMatch}
        listOpen={listOpen}
        text={text}
        send={send}
        still={still}
        textRef={attachText}
        listRef={listRef}
        onListOpen={setListOpen}
        onLayer={(index) => setSelection({ ...selection, index })}
        onMove={moveLayer}
        onText={onText}
        onSend={() => void submit()}
        onStage={stage}
        onClose={onExit}
      />
    ) : null

  return (
    <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-20" data-testid="pick-overlay">
      <button
        type="button"
        aria-label={copy.pickElement}
        className="pointer-events-auto absolute cursor-crosshair outline-none"
        style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        onClick={onClick}
        data-testid="pick-capture"
        {...menuTarget(PICK_MENU)}
      />
      {selection ? null : (
        <div
          className={cn(
            'pointer-events-none absolute inset-x-0 top-2 flex justify-center px-2 transition-opacity duration-150',
            hintCovered && 'opacity-0',
          )}
          data-testid="pick-hint"
          data-covered={hintCovered || undefined}
        >
          <p
            ref={hintRef}
            className="flex min-w-0 items-center gap-1.5 rounded-full border bg-popover py-0.5 pr-0.5 pl-2.5 text-popover-foreground text-xs shadow-lg/5"
          >
            <SquareMousePointer className="size-3.5 shrink-0 text-selection" />
            <span className="truncate">{copy.mode}</span>
            <Button
              variant="ghost"
              size="xs"
              className="pointer-events-auto h-6 shrink-0 rounded-full px-2 text-muted-foreground sm:h-6"
              onClick={onExit}
              data-testid="pick-exit"
            >
              {copy.exit}
              <Kbd className="h-4 min-w-4 text-[10px] [@media(pointer:coarse)]:hidden">Esc</Kbd>
            </Button>
          </p>
        </div>
      )}
      {hoverBox && hover ? (
        <OutlineBox
          box={hoverBox}
          label={`${hover.name} · ${hover.detail ?? shortLocation(hover.at)}`}
          tone="hover"
          testId="pick-hover"
          labelRef={hoverLabelRef}
        />
      ) : null}
      {pickedBox && layer ? (
        <OutlineBox
          box={pickedBox}
          label={isDocked ? null : `${shownName(layer)} · ${shortLocation(layer.at)}`}
          tone="picked"
          testId="pick-box"
        />
      ) : null}
      {panel && isDocked ? (dock ? createPortal(panel, dock) : null) : null}
      {panel && !isDocked && placement?.kind === 'beside' ? (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={copy.area}
          className="pointer-events-auto absolute flex flex-col gap-2 rounded-lg border bg-popover not-dark:bg-clip-padding p-3 text-popover-foreground text-xs shadow-lg/5 before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]"
          style={{ left: placement.left, top: placement.top, width: Math.min(POPOVER_WIDTH, stageSize.width - 16) }}
          data-testid="pick-popover"
        >
          {panel}
        </div>
      ) : null}
      <PageMenu menu={pickMenu.menu} close={pickMenu.close} testId="pick-menu">
        {(state) =>
          selection && layer ? (
            <PickMenuContent
              key={state.opened}
              state={state}
              layer={layer}
              index={selection.index}
              count={selection.layers.length}
              send={send}
              text={text}
              onSend={() => void submit()}
              onMove={moveLayer}
              onExit={onExit}
            />
          ) : null
        }
      </PageMenu>
    </div>
  )
}
