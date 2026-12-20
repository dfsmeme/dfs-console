import { copyOf } from '@dfs/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FrameStore } from '@/editor/frame-store'
import { useProjectAssets } from '@/lib/api'
import { createValueStore } from '@/lib/value-store'
import type { MediaProject } from '../../../shared/api'
import { focusCopy } from '../copy/timeline/focus'
import type { DirectoryTarget } from './directory'
import { type LocateFacts, locatePlace } from './locate'
import { canLoop, type LoopRange } from './loop'
import { findSegment, type RulerSegment } from './panels'
import { anchorOf, rangeFrames } from './place'
import { missPlace, settlePlaceRequest, usePlaceRequest } from './place-request'
import { findSelected, type Selected } from './references'
import type { FrameRange } from './time-range'
import type { RevealRequest } from './timeline'
import { useBoardSettled } from './use-panels'
import { memoryKeyOf, noteMemory, type RangeAnchors, readMemory } from './view-memory'

export const RANGE_LOOP = 'range'
const LOOP_SETTLE_MS = 150

export interface DeskOptions extends LocateFacts {
  project: MediaProject
  compositionId: string
  composition: string | null
  store: FrameStore
  ready: boolean
  settled: boolean
  selected: Selected | null
  panelOpen: boolean
  busy: boolean
  showAll: boolean
  loopRange: LoopRange | null
  onShowAll: (showAll: boolean) => void
  onLoopRange: (range: LoopRange | null) => void
  onRestore: (selected: Selected | null, panel: boolean) => void
  seek: (frame: number) => void
  pause: () => void
}

export function useTimelineDesk(options: DeskOptions) {
  const { project, compositionId, composition, store, fps, total, ready, settled, spans, rows, tracks } = options
  const { starts, pathOf, selected, panelOpen, busy, showAll, loopRange } = options
  const [memoryKey] = useState(() => memoryKeyOf(project.id, compositionId))
  const [stored] = useState(() => readMemory(memoryKey))
  const [range] = useState(() =>
    createValueStore<FrameRange | null>(null, (a, b) => a === b || (a?.from === b?.from && a?.to === b?.to)),
  )
  const [selecting, setSelecting] = useState(false)
  const [segmentKey, setSegmentKey] = useState<string | null>(null)
  const [reveal, setReveal] = useState<RevealRequest | null>(null)
  const act = useRef(options)
  act.current = options
  const anchors = useRef<RangeAnchors | null>(stored.range)
  const moving = useRef(false)

  useEffect(() => {
    if (!ready || !anchors.current) return
    const next = rangeFrames(spans, { kind: 'range', ...anchors.current }, fps, total)
    const current = range.get()
    moving.current = true
    if (next) range.set(next)
    else if (current && current.to > total)
      range.set(current.from < total - 1 ? { from: current.from, to: total } : null)
    moving.current = false
  }, [ready, spans, fps, total, range])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = range.subscribe(() => {
      const next = range.get()
      const facts = act.current
      if (!moving.current) {
        anchors.current = next && {
          from: anchorOf(facts.spans, next.from, facts.fps),
          to: anchorOf(facts.spans, next.to, facts.fps, true),
        }
      }
      clearTimeout(timer)
      timer = setTimeout(() => {
        noteMemory(memoryKey, { range: anchors.current })
        const { loopRange: looped, onLoopRange } = act.current
        if (looped?.key !== RANGE_LOOP) return
        onLoopRange(next && canLoop(next) ? { ...looped, ...next } : null)
      }, LOOP_SETTLE_MS)
    })
    return () => {
      unsubscribe()
      clearTimeout(timer)
      noteMemory(memoryKey, { range: anchors.current })
    }
  }, [range, memoryKey])

  const wantedItem = useRef(stored.item)
  const wantedSegment = useRef<string | null>(stored.segment)
  useEffect(() => {
    if (!wantedItem.current || !ready) return
    if (selected) {
      wantedItem.current = null
      return
    }
    const found = findSelected(tracks, wantedItem.current)
    if (!found) return
    wantedItem.current = null
    act.current.onRestore(found, stored.panel)
  }, [ready, tracks, selected, stored])
  useEffect(() => {
    if (wantedItem.current) return
    noteMemory(memoryKey, { item: selected?.item.key ?? null, panel: panelOpen })
  }, [selected, panelOpen, memoryKey])

  useEffect(() => {
    if (!ready || !wantedSegment.current) return
    const found = findSegment(rows, wantedSegment.current)
    if (!found) return
    wantedSegment.current = null
    const frame = store.get()
    if (frame >= found.from && frame < found.to) setSegmentKey(found.key)
  }, [ready, rows, store])
  const picked = useMemo(() => findSegment(rows, segmentKey), [rows, segmentKey])
  useEffect(() => {
    if (!wantedSegment.current) noteMemory(memoryKey, { segment: segmentKey })
    if (!picked) return
    return store.subscribe(() => {
      const frame = store.get()
      if (frame < picked.from || frame >= picked.to) setSegmentKey(null)
    })
  }, [segmentKey, picked, store, memoryKey])

  const pickSegment = useCallback((segment: RulerSegment) => {
    wantedSegment.current = null
    act.current.seek(segment.from)
    setSegmentKey(segment.key)
  }, [])
  const dropSegment = useCallback(() => {
    wantedSegment.current = null
    setSegmentKey(null)
  }, [])

  useEffect(() => {
    if (busy || (!selecting && !ready)) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input,textarea,[contenteditable],[role="menu"],[role="dialog"],[role="listbox"]')) return
      if (selecting) setSelecting(false)
      else if (range.get()) range.set(null)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, selecting, ready, range])

  const loopSelection = useCallback(() => {
    const { loopRange: looped, onLoopRange } = act.current
    const current = range.get()
    if (looped?.key === RANGE_LOOP) onLoopRange(null)
    else if (current && canLoop(current)) onLoopRange({ key: RANGE_LOOP, label: copyOf(focusCopy).range, ...current })
  }, [range])
  const show = useCallback(
    (span: FrameRange) => setReveal({ from: span.from, to: span.to, nonce: performance.now() }),
    [],
  )
  const clearRange = useCallback(() => {
    const { loopRange: looped, onLoopRange } = act.current
    if (looped?.key === RANGE_LOOP) onLoopRange(null)
    range.set(null)
  }, [range])

  const go = useCallback(
    (target: DirectoryTarget) => {
      const { seek, onRestore } = act.current
      if (target.kind === 'segment') {
        pickSegment(target.segment)
        show(target.segment)
        return
      }
      dropSegment()
      const span = target.kind === 'item' ? target.item : { from: target.frame, to: target.frame + 1 }
      seek(span.from)
      onRestore(target.kind === 'item' ? { kind: 'reference', item: target.item } : null, false)
      show(span)
    },
    [pickSegment, dropSegment, show],
  )

  const request = usePlaceRequest()
  const boardSettled = useBoardSettled()
  const assetsReady = useProjectAssets() !== null
  useEffect(() => {
    if (!request || !ready) return
    if (composition !== null && request.composition && request.composition !== composition) return
    const { place } = request
    const found = locatePlace(place, { spans, rows, tracks, starts, fps, total, pathOf })
    const { seek, pause, onRestore, onShowAll } = act.current
    if (found) {
      settlePlaceRequest()
      wantedItem.current = null
      pause()
      seek(found.from)
      setSelecting(false)
      if (found.range) range.set({ from: found.from, to: found.to })
      else if (range.get()) clearRange()
      wantedSegment.current = null
      setSegmentKey(found.segment ?? null)
      if (found.selected || !(found.range || found.segment)) onRestore(found.selected ?? null, false)
      show(found)
      return
    }
    if (!settled || !boardSettled || ((place.kind === 'line' || place.kind === 'clip') && !assetsReady)) return
    if (place.kind === 'clip' && !showAll) {
      onShowAll(true)
      return
    }
    missPlace(place)
  }, [
    request,
    ready,
    settled,
    boardSettled,
    assetsReady,
    composition,
    spans,
    rows,
    tracks,
    starts,
    fps,
    total,
    pathOf,
    showAll,
    range,
    clearRange,
    show,
  ])

  return {
    options,
    memoryKey,
    range,
    selecting,
    setSelecting,
    segmentKey: picked ? segmentKey : null,
    pickSegment,
    dropSegment,
    reveal,
    show,
    go,
    loopSelection,
    clearRange,
    rangeLooped: loopRange?.key === RANGE_LOOP,
  }
}

export type TimelineDesk = ReturnType<typeof useTimelineDesk>
