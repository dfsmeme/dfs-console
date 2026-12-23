import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, useCallback, useState } from 'react'
import { readStored, storageKeys, writeStored } from '@/lib/storage'
import { editorBodyCopy } from '../copy/editor/editor-body'
import {
  DIVIDER_HEIGHT,
  sheetShareAfter,
  sheetSplit,
  sidePanelMode,
  sidePanelWidth,
  stagePadding,
  storedHeight,
  storedShare,
  timelinePanelHeight,
} from './layout'

const RESIZE_STEP = 24

interface Size {
  width: number
  height: number
}

export function useEditorLayout({
  root,
  transportHeight,
  width,
  height,
  panelOpen,
  timelineContent,
}: {
  root: Size
  transportHeight: number
  width: number
  height: number
  panelOpen: boolean
  timelineContent: number | null
}) {
  const [storedTimelineHeight, setStoredTimelineHeight] = useState(() =>
    storedHeight(readStored(storageKeys.timelineHeight)),
  )
  const [sheetShare, setSheetShare] = useState(() => storedShare(readStored(storageKeys.sheetShare)))
  const aspect = width > 0 ? height / width : 0
  const chrome = transportHeight + DIVIDER_HEIGHT
  const panelMode = sidePanelMode(root.width, { available: root.height, chrome, aspect })
  const panelWidth = sidePanelWidth(root.width)
  const docked = panelOpen && (panelMode === 'side' || panelMode === 'stage')
  const panelBelow = panelOpen && !docked
  const sheetOpen = panelOpen && panelMode === 'sheet'
  const stageWidth = Math.max(0, root.width - (docked ? panelWidth : 0))
  const pictureRoom = panelMode === 'stage' ? root.width : stageWidth
  const padding = stagePadding(pictureRoom)
  const timelineHeight = timelinePanelHeight({
    stored: storedTimelineHeight,
    available: root.height,
    chrome,
    stageWidth: pictureRoom,
    aspect,
    panelBelow,
    sheet: sheetOpen,
    content: timelineContent,
  })
  const draggedHeight = useCallback(
    (dragged: number) =>
      timelinePanelHeight({ stored: dragged, available: root.height, chrome, stageWidth: pictureRoom, aspect }),
    [root.height, chrome, pictureRoom, aspect],
  )
  const sheetTimelineHeight = sheetOpen ? sheetSplit(timelineHeight, sheetShare, timelineContent).timeline : null

  const startSheetResize = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || sheetTimelineHeight === null) return
      event.preventDefault()
      const handle = event.currentTarget
      const startY = event.clientY
      const start = sheetTimelineHeight
      const block = timelineHeight
      let latest: number | null = null
      handle.setPointerCapture(event.pointerId)
      const onMove = (move: globalThis.PointerEvent) => {
        latest = sheetShareAfter(block, start + move.clientY - startY)
        setSheetShare(latest)
      }
      const onUp = (up: globalThis.PointerEvent) => {
        handle.removeEventListener('pointermove', onMove)
        handle.removeEventListener('pointerup', onUp)
        handle.removeEventListener('pointercancel', onUp)
        if (handle.hasPointerCapture(up.pointerId)) handle.releasePointerCapture(up.pointerId)
        if (latest !== null) writeStored(storageKeys.sheetShare, String(latest))
      }
      handle.addEventListener('pointermove', onMove)
      handle.addEventListener('pointerup', onUp)
      handle.addEventListener('pointercancel', onUp)
    },
    [sheetTimelineHeight, timelineHeight],
  )

  const resizeSheetByKey = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      const delta = event.key === 'ArrowUp' ? -RESIZE_STEP : event.key === 'ArrowDown' ? RESIZE_STEP : 0
      if (delta === 0 || sheetTimelineHeight === null) return
      event.preventDefault()
      event.stopPropagation()
      const next = sheetShareAfter(timelineHeight, sheetTimelineHeight + delta)
      setSheetShare(next)
      writeStored(storageKeys.sheetShare, next === null ? null : String(next))
    },
    [sheetTimelineHeight, timelineHeight],
  )

  const resetSheetShare = useCallback(() => {
    setSheetShare(null)
    writeStored(storageKeys.sheetShare, null)
  }, [])

  const startResize = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      const handle = event.currentTarget
      const startY = event.clientY
      const startHeight = timelineHeight
      handle.setPointerCapture(event.pointerId)
      const onMove = (move: globalThis.PointerEvent) => {
        setStoredTimelineHeight(draggedHeight(startHeight + startY - move.clientY))
      }
      const onUp = (up: globalThis.PointerEvent) => {
        handle.removeEventListener('pointermove', onMove)
        handle.removeEventListener('pointerup', onUp)
        handle.removeEventListener('pointercancel', onUp)
        if (handle.hasPointerCapture(up.pointerId)) handle.releasePointerCapture(up.pointerId)
        setStoredTimelineHeight((value) => {
          if (value !== null) writeStored(storageKeys.timelineHeight, String(value))
          return value
        })
      }
      handle.addEventListener('pointermove', onMove)
      handle.addEventListener('pointerup', onUp)
      handle.addEventListener('pointercancel', onUp)
    },
    [timelineHeight, draggedHeight],
  )

  const resizeByKey = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      const delta = event.key === 'ArrowUp' ? RESIZE_STEP : event.key === 'ArrowDown' ? -RESIZE_STEP : 0
      if (delta === 0) return
      event.preventDefault()
      event.stopPropagation()
      const next = draggedHeight(timelineHeight + delta)
      setStoredTimelineHeight(next)
      writeStored(storageKeys.timelineHeight, String(next))
    },
    [timelineHeight, draggedHeight],
  )

  const resetTimelineHeight = useCallback(() => {
    setStoredTimelineHeight(null)
    writeStored(storageKeys.timelineHeight, null)
  }, [])

  return {
    panelMode,
    panelWidth,
    sheetOpen,
    padding,
    timelineHeight,
    sheetTimelineHeight,
    startResize,
    resizeByKey,
    resetTimelineHeight,
    startSheetResize,
    resizeSheetByKey,
    resetSheetShare,
  }
}

export type EditorLayout = ReturnType<typeof useEditorLayout>

export function EditorBody({
  rootRef,
  layout,
  stage,
  transport,
  timeline,
  sidePanel,
  children,
}: {
  rootRef: Ref<HTMLDivElement>
  layout: EditorLayout
  stage: ReactNode
  transport: ReactNode
  timeline: ReactNode
  sidePanel: ReactNode
  children?: ReactNode
}) {
  const copy = useCopy(editorBodyCopy)

  const { panelMode, sheetOpen, timelineHeight, sheetTimelineHeight } = layout
  return (
    <div ref={rootRef} className="relative flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1">
          {stage}
          {panelMode === 'stage' ? sidePanel : null}
        </div>
        <div className="flex min-h-0 shrink-0">
          <div className="flex min-w-0 flex-1 flex-col">
            {transport}
            <button
              type="button"
              className="group/divider relative flex w-full shrink-0 cursor-row-resize touch-none items-center justify-center border-t bg-background outline-none"
              style={{ height: DIVIDER_HEIGHT }}
              aria-label={copy.resizePreview}
              onPointerDown={layout.startResize}
              onKeyDown={layout.resizeByKey}
              onDoubleClick={layout.resetTimelineHeight}
              data-testid="timeline-resize"
            >
              <span className="pointer-events-none absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-transparent transition-colors group-hover/divider:bg-primary/40 group-focus-visible/divider:bg-primary/60" />
              <span className="pointer-events-none relative h-1 w-10 rounded-full bg-border transition-colors group-hover/divider:bg-primary group-focus-visible/divider:bg-primary" />
            </button>
            <div
              className={cn('relative flex shrink-0 overflow-hidden', sheetOpen && 'flex-col')}
              style={{ height: timelineHeight }}
            >
              <div
                className={cn('min-w-0', sheetTimelineHeight === null ? 'h-full flex-1' : 'shrink-0')}
                style={sheetTimelineHeight === null ? undefined : { height: sheetTimelineHeight }}
                data-testid="timeline-slot"
              >
                {timeline}
              </div>
              {sheetOpen ? (
                <div className="relative z-50 h-0 shrink-0">
                  <button
                    type="button"
                    className="group/sheet absolute inset-x-0 -top-0.5 flex h-3 cursor-row-resize touch-none justify-center outline-none"
                    aria-label={copy.resizeTimeline}
                    onPointerDown={layout.startSheetResize}
                    onKeyDown={layout.resizeSheetByKey}
                    onDoubleClick={layout.resetSheetShare}
                    data-testid="sheet-resize"
                  >
                    <span className="pointer-events-none mt-[3px] h-1 w-10 rounded-full bg-border transition-colors group-hover/sheet:bg-primary group-focus-visible/sheet:bg-primary" />
                  </button>
                </div>
              ) : null}
              {panelMode === 'below' || panelMode === 'sheet' ? sidePanel : null}
            </div>
          </div>
        </div>
      </div>
      {panelMode === 'side' ? sidePanel : null}
      {children}
    </div>
  )
}
